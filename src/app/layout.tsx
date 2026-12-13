import type { Metadata } from 'next';
import { preferredTheme } from '@/lib/auth/pages';
import '@fontsource-variable/inter';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Campus Atlas | University Management System', template: '%s · Campus Atlas' },
  description: 'Secure access to your Campus Atlas university account.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await preferredTheme();
  return (
    <html lang="en" data-theme={theme}>
      <body className="min-h-dvh bg-canvas font-sans text-base text-ink tabular-nums antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-surface focus:p-3"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
