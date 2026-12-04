import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '../fixtures';
import { openScreen, SCREENS } from '../screens';
import { ROOT } from '../stack';

const OUT = path.join(ROOT, 'docs', 'screenshots');
const WIDTHS = [375, 768, 1440] as const;

test.skip(
  !process.env.SCREENSHOTS,
  'Set SCREENSHOTS=1 (npm run screenshots) to regenerate docs/screenshots.',
);

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test(`${theme} @ ${width}px`, async ({ browser }) => {
      test.setTimeout(180_000);
      for (const screen of SCREENS) {
        const page = await openScreen(browser, screen, theme, width);
        // No horizontal page scroll at any width.
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(
          overflow,
          `${screen.name} overflows horizontally at ${width}px (${theme})`,
        ).toBeLessThanOrEqual(0);
        await page.screenshot({
          path: path.join(OUT, `${screen.name}-${theme}-${width}.png`),
          fullPage: !screen.prepare,
        });
        await page.context().close();
      }
    });
  }
}
