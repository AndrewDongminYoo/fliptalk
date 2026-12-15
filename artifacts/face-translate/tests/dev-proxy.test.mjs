// Guards local development: the Vite dev server must hand `/api` requests to
// the API server on the same origin, as server.mjs does in production.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const viteBin = fileURLToPath(
  new URL('../node_modules/vite/bin/vite.js', import.meta.url),
);

const seen = [];
const api = http.createServer((req, res) => {
  seen.push({ method: req.method, url: req.url, headers: req.headers });
  req.resume();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end('{"api":true}');
});
let vite;
let host;

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

function request(path, { method = 'GET', headers = {} } = {}) {
  // node:http sends Origin and Host exactly as given; fetch() may not.
  return new Promise((resolve, reject) => {
    const req = http.request(
      `http://${host}${path}`,
      { method, headers: { Accept: 'text/html', ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            type: res.headers['content-type'],
            body: Buffer.concat(chunks).toString(),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

before(async () => {
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
  const port = await freePort();
  host = `127.0.0.1:${port}`;
  vite = spawn(process.execPath, [viteBin, '--config', 'vite.config.ts'], {
    cwd: root,
    env: {
      ...process.env,
      API_PROXY_TARGET: `http://127.0.0.1:${api.address().port}`,
      BASE_PATH: '/',
      PORT: String(port),
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const deadline = Date.now() + 30_000;
  for (;;) {
    assert.equal(vite.exitCode, null, 'Vite exited before it was ready');
    try {
      await request('/robots.txt');
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
});

after(async () => {
  if (vite && vite.exitCode === null) {
    const exited = new Promise((resolve) => vite.once('exit', resolve));
    vite.kill();
    await exited;
  }
  await new Promise((resolve) => api.close(resolve));
});

test('/api and everything below it reach the API server', async () => {
  seen.length = 0;
  const paths = ['/api', '/api?x=1', '/api/livez', '/api/conversations?x=1'];
  for (const path of paths) {
    const response = await request(path);
    assert.equal(response.type, 'application/json', path);
    assert.equal(response.body, '{"api":true}', path);
  }
  assert.deepEqual(
    seen.map((r) => r.url),
    paths,
  );
});

test('the browser Host is kept, so the API Origin check accepts the request', async () => {
  seen.length = 0;
  const origin = `http://${host}`;
  const response = await request('/api/conversations', {
    method: 'POST',
    headers: { Origin: origin },
  });
  assert.equal(response.status, 200);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].method, 'POST');
  assert.equal(seen[0].headers.origin, origin);
  assert.equal(seen[0].headers.host, host);
});

test('look-alike paths stay with the web app', async () => {
  seen.length = 0;
  for (const path of ['/apiary', '/api-docs', '/history?next=/api/livez']) {
    const response = await request(path);
    assert.equal(response.status, 200, path);
    assert.match(response.type, /text\/html/, path);
    assert.match(response.body, /id="root"/, path);
  }
  assert.deepEqual(seen, []);
});
