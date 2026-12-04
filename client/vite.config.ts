/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Overridable so the end-to-end suite can run an isolated stack beside the dev servers.
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:4000';
const port = Number(process.env.CLIENT_PORT ?? 5173);
const proxy = { '/api': { target: apiTarget, changeOrigin: false } };

// Same policy as deploy/security-headers.conf, so `vite preview` (and the production-mode
// end-to-end run) proves the built app works under it.
const securityHeaders = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: {
    port,
    strictPort: true,
    // Same-origin API in development: cookies stay first-party and SameSite=Strict works.
    proxy,
  },
  preview: { port, strictPort: true, proxy, headers: securityHeaders },
  build: {
    sourcemap: false,
    target: 'es2022',
    // Never inline fonts as data: URIs; the CSP allows fonts from 'self' only.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router'],
          radix: [
            '@radix-ui/react-dialog',
            '@radix-ui/react-dropdown-menu',
            '@radix-ui/react-select',
            '@radix-ui/react-tooltip',
            '@radix-ui/react-tabs',
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    css: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/**/*.d.ts', 'src/api/types.ts', 'src/routes/design-system/**'],
      reporter: ['text', 'text-summary', 'lcov'],
      // G5: client ≥ 70%.
      thresholds: { lines: 70, statements: 70, branches: 70, functions: 55 },
    },
  },
});
