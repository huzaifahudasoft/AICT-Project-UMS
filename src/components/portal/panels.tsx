import { Clock3 } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/ui/feedback';
import type { DashboardDto } from '@/modules/reports/dto';

export type View<R extends DashboardDto['role']> = Extract<DashboardDto, { role: R }>;

export function pkr(minor: number) {
  const rupees = Math.floor(minor / 100).toLocaleString('en');
  const paisa = minor % 100;
  return `PKR ${rupees}${paisa ? `.${String(paisa).padStart(2, '0')}` : ''}`;
}

function age(start: string, end: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(end) - Date.parse(start)) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${String(minutes)} min`;
  if (minutes < 1440) return `${String(Math.floor(minutes / 60))} hr`;
  const days = Math.floor(minutes / 1440);
  return `${String(days)} ${days === 1 ? 'day' : 'days'}`;
}

type Row = {
  id: string;
  title: string;
  reference: string;
  createdAt: string;
  badge: ReactNode;
  category: string;
};
export function WorkList({
  title,
  rows,
  now,
  empty,
  action,
  staff = false,
}: {
  title: string;
  rows: Row[];
  now: string;
  empty: string;
  action?: ReactNode;
  staff?: boolean;
}) {
  return (
    <section className="panel col-span-full" id={staff ? 'work' : 'approvals'}>
      <div className="section-head">
        <h2 className="subheading">{title}</h2>
        {action ?? (
          <span className="inline-flex items-center gap-2 text-xs text-muted">
            <Clock3 size={15} />
            Oldest first
          </span>
        )}
      </div>
      {rows.length ? (
        <table aria-label={title} className="block w-full table-fixed text-left text-sm md:table">
          <thead className="hidden bg-canvas/70 text-xs text-muted md:table-header-group">
            <tr className="[&>th]:px-5 [&>th]:py-3 [&>th]:font-medium">
              <th scope="col" className="w-[40%]">
                {staff ? 'Record' : 'Request'}
              </th>
              <th scope="col">{staff ? 'Queue' : 'Type'}</th>
              <th scope="col" className="w-[16%]">
                Age
              </th>
              <th scope="col" className="w-[25%]">
                {staff ? 'Next action' : 'Status'}
              </th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-line md:table-row-group">
            {rows.map((row) => (
              <tr
                key={row.id}
                className="grid grid-cols-[1fr_auto] items-center gap-2 px-5 py-4 md:table-row md:[&>*]:px-5 md:[&>*]:py-4"
              >
                <th scope="row" className="col-span-2 font-semibold">
                  {row.title}
                  <span className="mt-0.5 block text-xs font-normal text-muted">
                    {row.reference}
                  </span>
                </th>
                <td className="text-muted">{row.category}</td>
                <td className="text-muted">
                  <time dateTime={row.createdAt}>{age(row.createdAt, now)}</time>
                </td>
                <td className="col-span-2">{row.badge}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="Nothing waiting">{empty}</EmptyState>
      )}
    </section>
  );
}
