import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { languageTag, labelsLanguageTag, labelsFor } from '../src/lib/i18n.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/index.css');
const shell = read('../index.html');

test('page language is Korean and viewport allows browser magnification', () => {
  assert.match(shell, /<html lang="ko">/);
  assert.match(shell, /content="width=device-width, initial-scale=1.0"/);
  assert.doesNotMatch(shell, /maximum-scale|user-scalable/);
});

test('message language tags preserve regions and scripts', () => {
  for (const [code, expected] of Object.entries({
    KO: 'ko',
    'EN-US': 'en-US',
    'EN-GB': 'en-GB',
    'ZH-HANS': 'zh-Hans',
    'ZH-HANT': 'zh-Hant',
    'PT-BR': 'pt-BR',
    'PT-PT': 'pt-PT',
    JA: 'ja',
    AR: 'ar',
  })) {
    assert.equal(languageTag(code), expected);
  }
  assert.equal(languageTag(undefined), 'und');
  assert.equal(languageTag('not_a_tag'), 'und');
});

test('interface tags describe the labels rather than untranslated language choices', () => {
  assert.equal(labelsLanguageTag('KO'), 'ko');
  assert.equal(labelsLanguageTag('EN-US'), 'en');
  assert.equal(labelsLanguageTag('ZH-HANT'), 'zh-Hans');
  assert.equal(labelsLanguageTag('IT'), 'en');
  assert.equal(labelsFor('IT').language, 'Language');
  for (const code of ['KO', 'EN-US', 'JA', 'ZH-HANS', 'ES', 'FR', 'DE', 'VI']) {
    assert.ok(labelsFor(code).language);
    assert.ok(labelsFor(code).message);
  }
});

function rgb(h, s, l) {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
}

function token(name) {
  const value = css.match(
    new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`),
  );
  assert.ok(value, `missing color token ${name}`);
  return rgb(...value.slice(1).map(Number));
}

function luminance(color) {
  return color
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((total, c, i) => total + c * [0.2126, 0.7152, 0.0722][i], 0);
}

function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('waiting text, both transcript colors, and both listening colors meet 4.5:1', () => {
  const pairs = [
    ['waiting text', token('muted-foreground'), token('background')],
    ['top metadata', rgb(222, 45, 32), token('top-soft')],
    ['bottom metadata', rgb(12, 55, 32), token('bottom-soft')],
    ['top listening', [1, 1, 1], token('top-active')],
    ['bottom listening', [1, 1, 1], token('bottom-active')],
  ];
  for (const [name, foreground, background] of pairs) {
    const ratio = contrast(foreground, background);
    assert.ok(ratio >= 4.5, `${name}: ${ratio.toFixed(2)}:1`);
    console.log(`${name}: ${ratio.toFixed(2)}:1`);
  }
  assert.ok(
    contrast(token('foreground'), token('card')) >= 3,
    'textarea focus outline',
  );
});

test('contrast fixes remain applied to the affected rendered states', () => {
  const panel = read('../src/components/half-panel.tsx');
  const transcript = read('../src/components/transcript.tsx');
  assert.doesNotMatch(panel, /text-muted-foreground\/80/);
  assert.doesNotMatch(transcript, /opacity-70/);
  assert.match(panel, /bg-\[hsl\(var\(--acc-active\)\)\] text-white/);
  assert.match(panel, /focus-visible:outline-2/);
  assert.match(panel, /htmlFor=\{`language-\$\{side\}`\}/);
  assert.match(panel, /htmlFor=\{`draft-\$\{side\}`\}/);
});

test("transcript uses a named modal with the library's focus and dismissal management", () => {
  const page = read('../src/pages/conversation.tsx');
  assert.match(
    page,
    /import \* as Dialog from ['"]@radix-ui\/react-dialog['"]/,
  );
  assert.match(page, /<Dialog\.Root open=\{sheet\} onOpenChange=\{setSheet\}>/);
  for (const part of [
    'Trigger',
    'Portal',
    'Overlay',
    'Content',
    'Title',
    'Close',
  ]) {
    assert.ok(page.includes(`<Dialog.${part}`), `missing Dialog.${part}`);
  }
  assert.match(page, /aria-modal="true"/);
  assert.match(page, /aria-label="대화 기록 닫기"/);
});
