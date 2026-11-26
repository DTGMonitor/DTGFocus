'use client';

import { ThemeProvider } from 'next-themes';
import { useEffect, useState } from 'react';

export function AppThemeProvider({ children }: { children: React.ReactNode }) {
  // Prevents hydration mismatch
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) {
    return null;
  }

  // One provider for the whole app: `class` drives the --dtg-* tokens in globals.css,
  // `data-theme` is kept for anything that still reads it. The header toggle
  // (components/Reusable/HeaderComponents/ThemeToggle) changes both at once.
  return (
    <ThemeProvider attribute={['class', 'data-theme']} defaultTheme="system" enableSystem>
      {children}
    </ThemeProvider>
  );
}
