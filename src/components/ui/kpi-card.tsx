import { ArrowUpRight, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

const colors = {
  teal: 'bg-action/10 text-action',
  blue: 'bg-blue-500/10 text-[light-dark(#2058a8,#93c5fd)]',
  amber: 'bg-amber-500/15 text-[light-dark(#96500b,#fcd47c)]',
  violet: 'bg-violet-500/10 text-[light-dark(#6940af,#c4b5fd)]',
};
export function KpiCard({
  title,
  value,
  children,
  icon: Icon,
  color = 'teal',
  href,
  id,
  columns = 4,
}: {
  title: string;
  value: ReactNode;
  children: ReactNode;
  icon: LucideIcon;
  color?: keyof typeof colors;
  href?: string;
  id?: string;
  columns?: number;
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-2 text-sm font-medium text-muted max-md:pr-10">
        <span>{title}</span>
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-lg max-md:absolute max-md:top-4 max-md:right-4 ${colors[color]}`}
        >
          <Icon size={19} aria-hidden />
        </span>
      </div>
      <div className="heading my-1 md:my-2">{value}</div>
      <div className="flex flex-1 items-end justify-between gap-1 text-[13px]/5 text-muted">
        <div>{children}</div>
        {href && (
          <ArrowUpRight
            size={16}
            className="mb-0.5 shrink-0 text-muted group-hover:text-action print:hidden"
            aria-hidden
          />
        )}
      </div>
    </>
  );
  const style = `kpi relative flex flex-col ${columns === 2 ? 'wide:col-span-6' : columns === 3 ? 'wide:col-span-4' : ''}`;
  return href ? (
    <Link id={id} className={`${style} group hover:border-action`} href={href}>
      {content}
    </Link>
  ) : (
    <article id={id} aria-label={title} className={style}>
      {content}
    </article>
  );
}
