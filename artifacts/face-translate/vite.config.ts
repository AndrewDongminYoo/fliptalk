import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readdir, readFile, writeFile } from 'fs/promises';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'zlib';
import { defineConfig, type Plugin } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    'PORT environment variable is required but was not provided.',
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    'BASE_PATH environment variable is required but was not provided.',
  );
}

// The production document server (server.mjs) does not compress on the fly
// and the hosting proxy passes bytes through as-is, so ship Brotli and gzip
// copies of text assets next to the originals (GitHub #3: the uncompressed
// main script was the largest download before the first screen).
const COMPRESSIBLE = /\.(?:js|css|svg|json|txt|xml)$/;
const precompress = (): Plugin => ({
  name: 'precompress-assets',
  apply: 'build',
  async closeBundle() {
    const outDir = path.resolve(import.meta.dirname, 'dist/public');
    const files = (await readdir(outDir, { recursive: true })).filter((f) =>
      COMPRESSIBLE.test(f),
    );
    await Promise.all(
      files.map(async (file) => {
        const full = path.join(outDir, file);
        const body = await readFile(full);
        if (body.length < 1024) return;
        await writeFile(
          `${full}.br`,
          brotliCompressSync(body, {
            params: {
              [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
              [zlibConstants.BROTLI_PARAM_SIZE_HINT]: body.length,
            },
          }),
        );
        await writeFile(`${full}.gz`, gzipSync(body, { level: 9 }));
      }),
    );
  },
});

// Mirrors server.mjs in development: `/privacy` and `/terms` are standalone
// static pages.
const LEGAL_PAGES: Record<string, string> = {
  privacy: 'privacy.html',
  terms: 'terms.html',
};

const legalPages = (): Plugin => ({
  name: 'legal-pages',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const pathname = (req.url ?? '').split('?')[0];
      const prefix = `${basePath.replace(/\/$/, '')}/`;
      const name = pathname.startsWith(prefix)
        ? pathname.slice(prefix.length)
        : '';
      if (!Object.hasOwn(LEGAL_PAGES, name)) return next();
      const file = LEGAL_PAGES[name];
      try {
        const html = await readFile(
          path.resolve(import.meta.dirname, 'public', file),
          'utf8',
        );
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(html);
      } catch (error) {
        next(error);
      }
    });
  },
});

export default defineConfig({
  base: basePath,
  plugins: [
    legalPages(),
    precompress(),
    react(),
    tailwindcss(),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== 'production' &&
    process.env.REPL_ID !== undefined
      ? [
          await import('@replit/vite-plugin-cartographer').then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, '..'),
            }),
          ),
          await import('@replit/vite-plugin-dev-banner').then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    dedupe: ['@tanstack/react-query', 'react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
