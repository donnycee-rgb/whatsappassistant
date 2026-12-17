import localFont from 'next/font/local';

/**
 * Self-hosted variable fonts (downloaded from Fontsource) loaded through
 * next/font/local so builds never depend on a runtime font CDN request.
 * - Fraunces: display serif with opsz + SOFT axes (soft editorial headings).
 * - Hanken Grotesk: UI text, weights 400-600.
 * - JetBrains Mono: labels, handles, codes.
 */
export const fontDisplay = localFont({
  src: [
    { path: '../fonts/fraunces-latin-full-normal.woff2', weight: '100 900', style: 'normal' },
    { path: '../fonts/fraunces-latin-full-italic.woff2', weight: '100 900', style: 'italic' },
  ],
  variable: '--font-fraunces',
  display: 'swap',
  fallback: ['Iowan Old Style', 'Palatino Linotype', 'Georgia', 'serif'],
  adjustFontFallback: false,
});

export const fontSans = localFont({
  src: [{ path: '../fonts/hanken-grotesk-latin-wght-normal.woff2', weight: '100 900', style: 'normal' }],
  variable: '--font-hanken',
  display: 'swap',
  fallback: ['Segoe UI', 'system-ui', 'sans-serif'],
  adjustFontFallback: false,
});

export const fontMono = localFont({
  src: [{ path: '../fonts/jetbrains-mono-latin-wght-normal.woff2', weight: '100 800', style: 'normal' }],
  variable: '--font-jetbrains',
  display: 'swap',
  fallback: ['ui-monospace', 'Consolas', 'monospace'],
  adjustFontFallback: false,
});

export const fontVariables = `${fontDisplay.variable} ${fontSans.variable} ${fontMono.variable}`;
