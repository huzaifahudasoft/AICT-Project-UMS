import type { Metadata, Viewport } from 'next';
import { preferredTheme } from '@/lib/auth/pages';
import { resolveTimeZone } from '@/lib/config/timezone';
import { TimeZoneProvider } from '@/lib/time/context';
import '@fontsource-variable/inter';
import './globals.css';

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export const metadata: Metadata = {
  title: { default: 'UMS | University Management System', template: '%s · UMS' },
  description: 'Secure access to your UMS university account.',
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
        <TimeZoneProvider value={resolveTimeZone(process.env)}>{children}</TimeZoneProvider>
      </body>
    </html>
  );
}
