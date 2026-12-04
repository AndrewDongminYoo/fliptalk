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

export function privateShell(html) {
  return html
    .replace(
      /<title>.*?<\/title>/s,
      '<title>비공개 대화 기록 | 마주보기 번역</title>',
    )
    .replace(
      /<meta name="robots"[^>]*>/,
      '<meta name="robots" content="noindex, nofollow" />',
    )
    .replace(
      /<meta name="description"[^>]*>/,
      '<meta name="description" content="이 브라우저의 기기 세션에 연결된 비공개 대화 기록입니다." />',
    )
    .replace(/\s*<meta (?:property="og:[^"]+"|name="twitter:[^"]+")[^>]*>/g, '')
    .replace(/\s*<link rel="canonical"[^>]*>/g, '')
    .replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    .replace(
      '<section id="public-product"',
      '<section hidden id="public-product"',
    );
}

export function createAppServer({ directory = publicDir } = {}) {
  return createServer(async (req, res) => {
    // No APIs or device state are read by this public document server.
    res.setHeader('X-Content-Type-Options', 'nosniff');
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
    const isHistory = /^\/history(?:\/[^/]+)?\/?$/.test(pathname);
    const isHome = pathname === '/';
    res.setHeader('Cache-Control', 'no-cache');
    try {
      if (isHome || isHistory) {
        const html = await readFile(resolve(directory, 'index.html'), 'utf8');
        if (isHistory) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
          res.setHeader('Cache-Control', 'private, no-store');
        }
        return send(200, isHistory ? privateShell(html) : html);
      }
      const file = resolve(directory, `.${pathname}`);
      // Do not expose index.html aliases, dotfiles or directories as public pages.
      const segments = pathname.split('/');
      if (
        file.startsWith(`${resolve(directory)}${sep}`) &&
        !segments.some((part) => part.startsWith('.')) &&
        extname(file) &&
        extname(file) !== '.html' &&
        (await stat(file)).isFile()
      ) {
        if (pathname.startsWith('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
        return send(
          200,
          await readFile(file),
          mimeTypes[extname(file)] ?? 'application/octet-stream',
        );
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
