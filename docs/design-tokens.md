# Design tokens

Source: `client/src/styles/tokens.css` (CSS variables, RGB channels), mapped into Tailwind in
`client/tailwind.config.ts`. Light values on `:root`, dark values on `.dark`.

| Group       | Tokens                                                                                                                                                                                                                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typography  | Inter Variable (UI), JetBrains Mono Variable (hashes, IDs). Scale 12 / 13 / 14 (body) / 16 / 20 / 24 / 32. Weights 400 / 500 / 600. `tabular-nums` in tables.                                                                                                                                                                  |
| Colour      | `primary` #7C3AED (violet) with `accent` #F97352 (coral); violet-tinted neutrals; `success` emerald, `warning` amber, `danger` rose, `info` teal, each with `-soft` (tint) and `-text` (text on tint). Dark mode is "violet night": background #100C1C, surfaces #19132B / #201938, lighter violet `primary-emphasis` #C4B5FD. |
| Shape       | 4/8-pt spacing; `rounded-input` 10px; `rounded-card` 16px; 1px hairline borders.                                                                                                                                                                                                                                               |
| Depth       | `shadow-xs/sm/md/lg`: soft layered shadows, only on raised surfaces. Shadows are tinted violet. Dark mode adds a 1px inner highlight.                                                                                                                                                                                          |
| Motion      | `duration-fast` 150ms, `duration-base` 200ms, `ease-out` cubic-bezier(0.16, 1, 0.3, 1). Both drop to 0 under `prefers-reduced-motion`.                                                                                                                                                                                         |
| Breakpoints | `sm` 360, `md` 768, `lg` 1024, `xl` 1440.                                                                                                                                                                                                                                                                                      |

## Contrast (WCAG 2.2 AA requires 4.5:1 for text)

Regenerate and verify with `npm run check:contrast`.

| Pair                                    | Light | Dark  |
| --------------------------------------- | ----- | ----- |
| `foreground` on `background`            | 16.19 | 17.15 |
| `foreground` on `surface`               | 17.51 | 16.01 |
| `muted-foreground` on `background`      | 6.33  | 8.82  |
| `muted-foreground` on `surface`         | 6.84  | 8.23  |
| `muted-foreground` on `subtle`          | 6.00  | 7.04  |
| `primary-foreground` on `primary`       | 5.70  | 5.70  |
| `primary-foreground` on `primary-hover` | 7.10  | 6.54  |
| `primary-emphasis` on `surface`         | 7.10  | 9.73  |
| `primary-emphasis` on `primary-soft`    | 6.07  | 7.76  |
| `success-text` on `success-soft`        | 5.11  | 9.57  |
| `warning-text` on `warning-soft`        | 5.31  | 10.21 |
| `danger-text` on `danger-soft`          | 5.65  | 8.56  |
| `info-text` on `info-soft`              | 4.95  | 10.05 |
| `danger-foreground` on `danger`         | 4.70  | 4.70  |
| `danger-foreground` on `danger-hover`   | 6.29  | 6.29  |
| `danger-text` on `surface`              | 6.29  | 9.50  |
| `accent-text` on `accent-soft`          | 5.31  | 8.95  |
| `accent-text` on `surface`              | 5.94  | 10.50 |
| `success-text` on `surface`             | 5.48  | 11.78 |
| `info-text` on `surface`                | 5.36  | 12.39 |
| `primary-emphasis` on `subtle`          | 6.22  | 8.33  |
| `foreground` on `subtle`                | 15.34 | 13.71 |
| `foreground` on `surface-raised`        | 17.51 | 14.89 |
| `muted-foreground` on `surface-raised`  | 6.84  | 7.65  |
