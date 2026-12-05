// Measures what delays the first usable screen (GitHub #3).
//
//   node scripts/measure-first-load.mjs [url] [--runs=3] [--network=none|4g|3g] [--returning]
//
// Each run uses a fresh browser profile (first visit: no cache, no cookies)
// unless --returning is given, which loads the page once and measures the
// second load (assets cached, cookies kept). Prints when the conversation
// screen became usable and the request waterfall that led up to it.
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const url =
  args.find((a) => !a.startsWith('--')) ??
  'https://flip-talk-translator.replit.app/';
const opt = (name, fallback) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const runs = Number(opt('runs', '3'));
const network = opt('network', 'none');
const returning = args.includes('--returning');

// Chrome DevTools presets (throughput in bytes/s, latency in ms).
const PROFILES = {
  '4g': {
    latency: 150,
    down: (9 * 1024 * 1024) / 8,
    up: (1.5 * 1024 * 1024) / 8,
  },
  '3g': {
    latency: 562.5,
    down: ((1.6 * 1024 * 1024) / 8) * 0.9,
    up: ((750 * 1024) / 8) * 0.9,
  },
};

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ['--no-sandbox'],
});

for (let run = 1; run <= runs; run++) {
  const context = await browser.newContext({
    viewport: { width: 402, height: 874 },
  });
  // Records, on the page's own clock, when the conversation screen appeared,
  // so it can be compared with the request waterfall below.
  await context.addInitScript(() => {
    const check = () => {
      if (
        window.__usableAt === undefined &&
        document.querySelector('[data-testid="input-draft-bottom"]')
      )
        window.__usableAt = Math.round(performance.now());
    };
    new MutationObserver(check).observe(document, {
      childList: true,
      subtree: true,
    });
  });
  const page = await context.newPage();
  if (returning) {
    await page.goto(url);
    await page.getByTestId('input-draft-bottom').waitFor({ timeout: 60_000 });
  }
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  if (PROFILES[network]) {
    const p = PROFILES[network];
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: p.latency,
      downloadThroughput: p.down,
      uploadThroughput: p.up,
    });
  }
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'commit' });
  await page.getByTestId('input-draft-bottom').waitFor({ timeout: 60_000 });
  const usable = Date.now() - t0;
  const timing = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paint = Object.fromEntries(
      performance.getEntriesByType('paint').map((e) => [e.name, e.startTime]),
    );
    const resources = performance
      .getEntriesByType('resource')
      .filter((r) => /\/(assets|api)\//.test(r.name))
      .map((r) => ({
        name: new URL(r.name).pathname.replace(/^\/assets\//, 'assets/'),
        method: r.initiatorType,
        start: Math.round(r.startTime),
        end: Math.round(r.responseEnd),
        ttfb: Math.round(r.responseStart - r.requestStart),
        bytes: r.transferSize,
        encoded: r.encodedBodySize,
        decoded: r.decodedBodySize,
      }));
    return {
      usableAt: window.__usableAt ?? -1,
      htmlEnd: Math.round(nav.responseEnd),
      htmlTtfb: Math.round(nav.responseStart - nav.requestStart),
      domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
      firstContentfulPaint: Math.round(paint['first-contentful-paint'] ?? -1),
      resources,
    };
  });
  console.log(
    `\nrun ${run} (${network}${returning ? ', returning' : ', first visit'}): usable after ${usable} ms` +
      ` | html ttfb ${timing.htmlTtfb} end ${timing.htmlEnd}` +
      ` | DCL ${timing.domContentLoaded} | FCP ${timing.firstContentfulPaint}` +
      ` | screen shown at ${timing.usableAt} (page clock)`,
  );
  for (const r of timing.resources) {
    console.log(
      `  ${String(r.start).padStart(5)} → ${String(r.end).padStart(5)} ms  ttfb ${String(r.ttfb).padStart(4)}  ` +
        `${String(r.bytes).padStart(7)} B wire / ${String(r.decoded).padStart(7)} B  ${r.name}`,
    );
  }
  await context.close();
}
await browser.close();
