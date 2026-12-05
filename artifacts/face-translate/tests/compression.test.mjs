// Guards GitHub #3: the published main script must travel compressed.
// Builds the app from scratch (so a stale dist/ cannot hide a regression in
// vite.config.ts), starts the real production server (server.mjs) as its own
// process, and checks the main script and stylesheet on the wire.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { execFile, spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const publicDir = fileURLToPath(new URL('../dist/public/', import.meta.url));

let server;
let origin;
let assets;

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

function get(path, acceptEncoding) {
  // node:http keeps the raw body; fetch() would decode it transparently.
  return new Promise((resolve, reject) => {
    http
      .get(
        `${origin}${path}`,
        { headers: { 'Accept-Encoding': acceptEncoding } },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
        },
      )
      .on('error', reject);
  });
}

before(async () => {
  const port = await freePort();
  await promisify(execFile)(
    'pnpm',
    [
      'exec',
      'vite',
      'build',
      '--config',
      'vite.config.ts',
      '--logLevel',
      'warn',
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(port),
        BASE_PATH: '/',
        NODE_ENV: 'production',
      },
      maxBuffer: 16 * 1024 * 1024,
    },
  );

  const html = await readFile(`${publicDir}index.html`, 'utf8');
  const js = html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1];
  const css = html.match(/<link[^>]+href="(\/assets\/[^"]+\.css)"/)?.[1];
  assert.ok(js, 'built index.html references a main script');
  assert.ok(css, 'built index.html references a stylesheet');
  assets = [
    { path: js, type: /javascript/ },
    { path: css, type: /css/ },
  ];

  server = spawn(process.execPath, ['server.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.once('exit', (code) =>
      reject(new Error(`server.mjs exited early with code ${code}`)),
    );
    server.stdout.on('data', (chunk) => {
      if (/listening on port/.test(String(chunk))) resolve();
    });
  });
  origin = `http://127.0.0.1:${port}`;
});

after(() => {
  server?.removeAllListeners('exit');
  server?.kill();
});

test('build writes Brotli and gzip copies of the main script and stylesheet', async () => {
  for (const { path } of assets) {
    const file = `${publicDir}${path.slice(1)}`;
    for (const suffix of ['.br', '.gz']) {
      assert.ok(
        (await stat(file + suffix)).isFile(),
        `${path}${suffix} is missing from the build`,
      );
    }
  }
});

test('main script and stylesheet are served compressed with Vary: Accept-Encoding', async () => {
  for (const { path, type } of assets) {
    const plain = await get(path, 'identity');
    assert.equal(plain.status, 200, path);
    assert.equal(plain.headers['content-encoding'], undefined, path);
    assert.match(plain.headers.vary ?? '', /Accept-Encoding/, path);

    for (const [accept, coding] of [
      ['gzip, deflate, br, zstd', 'br'],
      ['br', 'br'],
      ['gzip', 'gzip'],
      ['gzip, deflate', 'gzip'],
      ['br;q=0, gzip', 'gzip'],
    ]) {
      const res = await get(path, accept);
      const label = `${path} with Accept-Encoding: ${accept}`;
      assert.equal(res.status, 200, label);
      assert.equal(res.headers['content-encoding'], coding, label);
      assert.match(res.headers['content-type'], type, label);
      assert.match(res.headers.vary ?? '', /Accept-Encoding/, label);
      assert.ok(
        res.body.length < plain.body.length / 2,
        `${label}: ${res.body.length} bytes is not well under ${plain.body.length}`,
      );
      const decoded =
        coding === 'br' ? brotliDecompressSync(res.body) : gunzipSync(res.body);
      assert.ok(decoded.equals(plain.body), `${label} decodes to the original`);
    }
  }
});
