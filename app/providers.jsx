// app/providers.jsx
'use client';

// The theme is owned by AppThemeProvider (components/theme-provider.tsx), which sets both
// the `dark` class (what app/globals.css keys off) and `data-theme`. A second, nested
// ThemeProvider used to live here; it made useTheme() return a different theme from the
// one the page was painted with, so a toggle could not change the whole app.
export function Providers({ children }) {
  return children;
}
