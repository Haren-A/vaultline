// Verifies that every text/background token pair in tokens.css meets WCAG 2.2 AA (4.5:1)
// in both light and dark themes. Exits non-zero on any failure.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(path.join(root, 'client/src/styles/tokens.css'), 'utf8');

function parseBlock(selector) {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf('}', start));
  const tokens = {};
  for (const m of body.matchAll(/--color-([a-z-]+):\s*(\d+) (\d+) (\d+);/g)) {
    tokens[m[1]] = [Number(m[2]), Number(m[3]), Number(m[4])];
  }
  return tokens;
}

const themes = { light: parseBlock(':root'), dark: parseBlock('.dark') };

const luminance = ([r, g, b]) => {
  const c = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const PAIRS = [
  ['foreground', 'background'],
  ['foreground', 'surface'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'surface'],
  ['muted-foreground', 'subtle'],
  ['primary-foreground', 'primary'],
  ['primary-foreground', 'primary-hover'],
  ['primary-emphasis', 'surface'],
  ['primary-emphasis', 'primary-soft'],
  ['success-text', 'success-soft'],
  ['warning-text', 'warning-soft'],
  ['danger-text', 'danger-soft'],
  ['info-text', 'info-soft'],
  ['danger-foreground', 'danger'],
  ['danger-foreground', 'danger-hover'],
  ['danger-text', 'surface'],
  ['accent-text', 'accent-soft'],
  ['accent-text', 'surface'],
  ['success-text', 'surface'],
  ['info-text', 'surface'],
  ['primary-emphasis', 'subtle'],
  ['foreground', 'subtle'],
  ['foreground', 'surface-raised'],
  ['muted-foreground', 'surface-raised'],
];

let failures = 0;
process.stdout.write('| Pair | Light | Dark |\n| --- | --- | --- |' + '\n');
for (const [fg, bg] of PAIRS) {
  const cells = Object.values(themes).map((t) => {
    if (!t[fg] || !t[bg]) throw new Error(`Missing token ${fg} or ${bg}`);
    const r = ratio(t[fg], t[bg]);
    if (r < 4.5) failures += 1;
    return `${r.toFixed(2)}${r < 4.5 ? ' ✗' : ''}`;
  });
  process.stdout.write(`| \`${fg}\` on \`${bg}\` | ${cells.join(' | ')} |` + '\n');
}
process.stdout.write(
  `${failures ? `\n${failures} pair(s) below 4.5:1` : '\nAll pairs meet WCAG 2.2 AA.'}\n`,
);
process.exit(failures ? 1 : 0);
