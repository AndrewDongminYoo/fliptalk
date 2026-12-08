import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';

process.env['NODE_ENV'] = 'test';
process.env['LOG_LEVEL'] = 'silent';

let dbm: typeof import('@workspace/db');
let health: typeof import('../src/routes/health');
let readiness: typeof import('../src/lib/readiness');
const servers: Server[] = [];

before(async () => {
  dbm = await import('@workspace/db');
  health = await import('../src/routes/health');
  readiness = await import('../src/lib/readiness');
});

after(async () => {
  await Promise.all(
    servers.map((server) => new Promise<void>((r) => server.close(() => r()))),
  );
  await dbm.pool.end();
});

async function serve(app: express.Express) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/healthz`;
}

test('real app checks the database without reading or setting session cookies', async () => {
  const app = (await import('../src/app')).default;
  const url = await serve(app);
  const res = await fetch(url, {
    headers: { Cookie: '__Host-ft_auth=expired; ft_sid=invalid' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('set-cookie'), null);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('database failure returns uncached 503 without leaking details', async () => {
  const app = express();
  app.use(
    '/api',
    health.createHealthRouter(async () => {
      throw new Error('private database connection detail');
    }),
  );
  const res = await fetch(await serve(app));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { status: 'unavailable' });
});

test('stalled probes return 503, share work, and recover after the database recovers', async () => {
  let calls = 0;
  let finish!: () => void;
  const probe = readiness.createReadinessProbe(() => {
    calls++;
    if (calls === 1)
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    return Promise.resolve();
  }, 20);
  const app = express();
  app.use('/api', health.createHealthRouter(probe));
  const url = await serve(app);
  const responses = await Promise.all([fetch(url), fetch(url)]);
  assert.deepEqual(
    responses.map((r) => r.status),
    [503, 503],
  );
  assert.equal((await fetch(url)).status, 503);
  assert.equal(calls, 1, 'timed-out work must not enqueue more DB operations');
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await fetch(url)).status, 200);
  assert.equal(calls, 2);
});

test('a rejected probe can recover on the next check', async () => {
  let calls = 0;
  const probe = readiness.createReadinessProbe(async () => {
    if (++calls === 1) throw new Error('offline');
  }, 20);
  await assert.rejects(probe(), /offline/);
  await probe();
  assert.equal(calls, 2);
});

test('liveness answers without touching the database', async () => {
  let checks = 0;
  const app = express();
  app.use(
    '/api',
    health.createHealthRouter(async () => {
      checks += 1;
    }),
  );
  const url = (await serve(app)).replace('/healthz', '/livez');
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { status: 'ok' });
  assert.equal(checks, 0);
});
