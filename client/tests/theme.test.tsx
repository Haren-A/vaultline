import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeToggle } from '@/components/theme-toggle';
import { THEME_STORAGE_KEY } from '@/components/theme-provider';
import { renderWithProviders } from './renderWithProviders';

describe('ThemeToggle', () => {
  it('switches to dark mode, applies the class and persists the choice', async () => {
    renderWithProviders(<ThemeToggle />);
    expect(document.documentElement).not.toHaveClass('dark');

    await userEvent.click(screen.getByRole('button', { name: /change theme/i }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /dark/i }));

    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('restores a saved theme on load', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderWithProviders(<ThemeToggle />);
    expect(document.documentElement).toHaveClass('dark');
  });

  it('ignores a tampered stored value', () => {
    localStorage.setItem(THEME_STORAGE_KEY, '<script>');
    renderWithProviders(<ThemeToggle />);
    expect(screen.getByRole('button', { name: /theme: system/i })).toBeInTheDocument();
  });
});
