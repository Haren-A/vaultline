import { describe, expect, it } from 'vitest';
import axe from 'axe-core';
import { DesignSystemPage } from '@/routes/design-system/DesignSystemPage';
import { NotFoundPage } from '@/routes/system-pages';
import { renderWithProviders } from './renderWithProviders';

/* jsdom cannot compute colour, so contrast is checked in the browser by Playwright + axe (G8)
   and by the token contrast table in docs/design-tokens.md. */
async function seriousViolations(container: HTMLElement) {
  const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

describe('accessibility (axe-core)', () => {
  it('design-system gallery has no serious or critical violations', async () => {
    const { container } = renderWithProviders(<DesignSystemPage />);
    expect(await seriousViolations(container)).toEqual([]);
  });

  it('404 page has no serious or critical violations', async () => {
    const { container } = renderWithProviders(<NotFoundPage />);
    expect(await seriousViolations(container)).toEqual([]);
  });
});
