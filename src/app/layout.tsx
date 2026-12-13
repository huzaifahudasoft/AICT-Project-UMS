import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { GraduationCap } from 'lucide-react';
import { ThemePicker } from '@/components/ui/theme-picker';
import '@fontsource-variable/inter';
import './globals.css';

export const metadata: Metadata = {
  title: 'Campus Atlas | University Management System',
  description: 'Campus Atlas university management system API health.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const saved = (await cookies()).get('ums_theme')?.value;
  const theme = saved === 'light' || saved === 'dark' ? saved : 'system';

  return (
    <html lang="en" data-theme={theme}>
      <body className="min-h-dvh bg-canvas font-sans text-base text-ink tabular-nums antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:bg-surface focus:p-3"
        >
          Skip to content
        </a>
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-8 lg:px-12">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-lg bg-action text-on-action">
                <GraduationCap aria-hidden="true" size={24} />
              </span>
              <span className="text-lg font-bold tracking-tight sm:text-xl">Campus Atlas</span>
              <span className="ml-2 hidden border-l border-line pl-5 text-sm text-muted md:block">
                University Management System
              </span>
            </div>
            <ThemePicker initial={theme} />
          </div>
        </header>
        <main id="main" className="mx-auto max-w-4xl px-4 py-8 sm:px-8 sm:py-16">
          {children}
        </main>
      </body>
    </html>
  );
}
