import Image from 'next/image';
import Link from 'next/link';
import { ArrowDownRight } from 'lucide-react';
import { Brand } from '@/components/ui/brand';
import { ThemePicker } from '@/components/ui/theme-picker';
import { preferredTheme } from '@/lib/auth/pages';

export async function Frame({
  children,
  csrfToken,
}: {
  children: React.ReactNode;
  csrfToken?: string;
}) {
  return (
    <div className="relative grid min-h-svh grid-rows-[auto_1fr] bg-surface md:grid-cols-[1fr_minmax(420px,1fr)] md:grid-rows-1">
      <div className="flex flex-col bg-[#0d2f3f]">
        <div className="flex h-[72px] items-center px-4 sm:px-8 md:h-[clamp(110px,16svh,160px)] md:px-[8%]">
          <Brand />
        </div>
        <div
          className={`relative h-[clamp(124px,41vw,190px)] md:h-auto md:flex-1 ${csrfToken ? 'hidden md:block' : ''}`}
        >
          <Image
            src="/campus-dusk.webp"
            alt=""
            fill
            unoptimized
            preload
            className="object-cover object-top md:object-[center_12%]"
          />
        </div>
      </div>
      <div className="absolute top-[13px] right-3 sm:right-8 md:top-7 lg:right-10">
        <ThemePicker
          initial={await preferredTheme()}
          auth={csrfToken ? { csrfToken } : undefined}
        />
      </div>
      <div className="flex min-w-0 flex-col px-6 sm:px-10 lg:px-16">
        <main
          id="main"
          className="mx-auto flex w-full max-w-[408px] flex-1 flex-col justify-center pt-8 pb-9 md:pt-24 md:pb-12"
        >
          {children}
        </main>
        <footer className="flex items-center justify-between gap-2 border-t border-line py-3 text-xs text-muted md:py-5">
          <span>© {new Date().getFullYear()} Campus Atlas</span>
          {!csrfToken && (
            <Link
              href="/#status"
              prefetch={false}
              className="inline-flex min-h-11 items-center gap-1.5 font-medium hover:text-action hover:underline"
            >
              System status <ArrowDownRight size={15} aria-hidden="true" />
            </Link>
          )}
        </footer>
      </div>
    </div>
  );
}
