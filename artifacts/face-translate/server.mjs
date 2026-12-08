import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDir = fileURLToPath(new URL('./dist/public/', import.meta.url));
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2',
};

// Metadata for private, per-identity client routes. Generic on purpose: the
// document server never reads sessions, so no account data can reach HTML.
const PRIVATE_PAGES = {
  history: {
    title: '비공개 대화 기록 | 마주보기 번역',
    description:
      '로그인한 Google 계정 또는 이 브라우저의 게스트 기록에 연결된 비공개 대화 기록입니다.',
  },
  account: {
    title: '계정 | 마주보기 번역',
    description:
      'Google 계정 로그인 상태와 이 브라우저의 게스트 기록을 관리하는 비공개 페이지입니다.',
  },
};

// Standalone legal documents served only at their clean URLs.
export const LEGAL_PAGES = {
  '/privacy': 'privacy.html',
  '/terms': 'terms.html',
};

export function privateShell(html, page = PRIVATE_PAGES.history) {
  return html
    .replace(/<title>.*?<\/title>/s, `<title>${page.title}</title>`)
    .replace(
      /<meta\s+name="robots"[^>]*>/,
      '<meta name="robots" content="noindex, nofollow" />',
    )
    .replace(
      /<meta\s+name="description"[^>]*>/,
      `<meta name="description" content="${page.description}" />`,
    )
    .replace(
      /\s*<meta\s+(?:property="og:[^"]+"|name="twitter:[^"]+")[^>]*>/g,
      '',
    )
    .replace(/\s*<link\s+rel="canonical"[^>]*>/g, '')
    .replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    .replace(
      /<section(\s+)id="public-product"/,
      '<section hidden$1id="public-product"',
    );
}

// Brotli/gzip copies written at build time (see vite.config.ts). Serving them
// cuts the main script from ~590 kB to ~160 kB on the wire (GitHub #3).
const COMPRESSIBLE = /\.(?:js|css|svg|json|txt|xml)$/;
const ENCODINGS = [
  { name: 'br', suffix: '.br' },
  { name: 'gzip', suffix: '.gz' },
];

function accepts(header, coding) {
  return String(header ?? '')
    .split(',')
    .some((part) => {
      const [name, ...params] = part.trim().toLowerCase().split(';');
      if (name !== coding) return false;
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return !q || Number(q.slice(2)) > 0;
    });
}

async function precompressed(file, headers) {
  if (!COMPRESSIBLE.test(file)) return null;
  for (const { name, suffix } of ENCODINGS) {
    if (!accepts(headers['accept-encoding'], name)) continue;
    try {
      if ((await stat(file + suffix)).isFile()) {
        return { name, file: file + suffix };
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return null;
}

function hostOnly(value) {
  const h = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '');
  return h.replace(/\/.*$/, '').replace(/:\d+$/, '');
}

/**
 * In a published deployment with AUTH_PUBLIC_ORIGIN set, requests arriving on
 * one of the deployment's other own domains (PUBLIC_DOMAINS, or Replit's
 * REPLIT_DOMAINS; e.g. the fly.dev or old replit.app address) are permanently
 * redirected to the canonical origin. Hosts outside that list are never
 * trusted as redirect sources.
 */
export function canonicalRedirect(req, env = process.env) {
  const deployed =
    env.REPLIT_DEPLOYMENT === '1' || env.NODE_ENV === 'production';
  if (!deployed || !env.AUTH_PUBLIC_ORIGIN) return null;
  let canonical;
  try {
    const raw = env.AUTH_PUBLIC_ORIGIN.trim();
    canonical = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const forwarded = req.headers['x-forwarded-host'];
  const rawHost =
    (typeof forwarded === 'string' && forwarded.split(',')[0]) ||
    req.headers.host ||
    '';
  const host = hostOnly(rawHost);
  if (!host || host === canonical.hostname) return null;
  const own = (env.PUBLIC_DOMAINS ?? env.REPLIT_DOMAINS ?? '')
    .split(',')
    .map(hostOnly)
    .filter(Boolean);
  if (!own.includes(host)) return null;
  const path = req.url?.startsWith('/') ? req.url : '/';
  return `${canonical.origin}${path}`;
}

/**
 * `api`, when given, is a Node request handler (the Express app) that receives
 * every `/api` and `/api/*` request, so one process serves the web app and the
 * API on one origin. Without it, `/api` paths get the document server's 404.
 */
export function createAppServer({
  directory = publicDir,
  env = process.env,
  api = null,
} = {}) {
  return createServer(async (req, res) => {
    const rawPath = (req.url ?? '').split('?')[0];
    if (api && (rawPath === '/api' || rawPath.startsWith('/api/'))) {
      // Before the canonical redirect: API calls (and health checks on the
      // platform address) must never be answered with a 301.
      return api(req, res);
    }
    // No APIs or device state are read by this public document server.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const target = canonicalRedirect(req, env);
    if (target) {
      res.writeHead(301, {
        Location: target,
        'Cache-Control': 'public, max-age=3600',
      });
      return res.end();
    }
    const send = (status, body, type = 'text/html; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return send(405, 'Method not allowed', 'text/plain; charset=utf-8');
    }
    let pathname;
    try {
      pathname = decodeURIComponent(
        new URL(req.url, 'http://localhost').pathname,
      );
    } catch {
      return send(400, 'Bad request', 'text/plain; charset=utf-8');
    }
    if (pathname.includes('\0') || pathname.includes('\\')) {
      return send(400, 'Bad request', 'text/plain; charset=utf-8');
    }
    const privatePage = /^\/history(?:\/[^/]+)?\/?$/.test(pathname)
      ? PRIVATE_PAGES.history
      : /^\/account\/?$/.test(pathname)
        ? PRIVATE_PAGES.account
        : null;
    const isHome = pathname === '/';
    res.setHeader('Cache-Control', 'no-cache');
    try {
      // Standalone public documents (linked from the Google consent screen);
      // readable without JavaScript or the API.
      if (Object.hasOwn(LEGAL_PAGES, pathname)) {
        return send(
          200,
          await readFile(resolve(directory, LEGAL_PAGES[pathname]), 'utf8'),
        );
      }
      if (isHome || privatePage) {
        const html = await readFile(resolve(directory, 'index.html'), 'utf8');
        if (privatePage) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('Referrer-Policy', 'same-origin');
        }
        return send(200, privatePage ? privateShell(html, privatePage) : html);
      }
      const file = resolve(directory, `.${pathname}`);
      // Do not expose index.html aliases, dotfiles or directories as public pages.
      const segments = pathname.split('/');
      if (
        file.startsWith(`${resolve(directory)}${sep}`) &&
        !segments.some((part) => part.startsWith('.')) &&
        extname(file) &&
        extname(file) !== '.html' &&
        // Compressed copies are only served through Content-Encoding.
        !['.br', '.gz'].includes(extname(file)) &&
        (await stat(file)).isFile()
      ) {
        if (pathname.startsWith('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
        const type = mimeTypes[extname(file)] ?? 'application/octet-stream';
        const encoding = await precompressed(file, req.headers);
        if (encoding) {
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Encoding', encoding.name);
          return send(200, await readFile(encoding.file), type);
        }
        if (COMPRESSIBLE.test(file)) res.setHeader('Vary', 'Accept-Encoding');
        return send(200, await readFile(file), type);
      }
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
        console.error('Unable to serve public document', error);
        return send(500, 'Internal server error', 'text/plain; charset=utf-8');
      }
    }
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return send(
      404,
      '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>페이지를 찾을 수 없습니다 | 마주보기 번역</title></head><body><main><h1>페이지를 찾을 수 없습니다</h1><p>주소를 확인하거나 <a href="/">마주보기 번역 홈으로 이동하세요</a>.</p></main></body></html>',
    );
  });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }
  createAppServer().listen(port, '0.0.0.0', () => {
    console.log(`Public web server listening on port ${port}`);
  });
}
