import { expectAccessible, test } from '../fixtures';
import { openScreen, SCREENS } from '../screens';

// G8 / T30: axe-core finds no serious or critical issue on any screen, in either theme.
for (const theme of ['light', 'dark'] as const) {
  test.describe(`accessibility (${theme})`, () => {
    for (const screen of SCREENS) {
      test(`T30 ${screen.name}`, async ({ browser }) => {
        const page = await openScreen(browser, screen, theme, 1280);
        await expectAccessible(page, `${screen.name} (${theme})`);
        await page.context().close();
      });
    }
  });
}
