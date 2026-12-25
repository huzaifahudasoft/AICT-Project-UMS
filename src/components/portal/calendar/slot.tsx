import { CheckCircle2, FilePenLine } from 'lucide-react';
import { parseCampusDate } from '@/lib/time';
import type { SlotDto, TimetableEntry } from '@/modules/calendar/dto';
import type { useAccount } from '../shell';

export type Term = ReturnType<typeof useAccount>['info']['terms'][number];
export type Change =
  | { action: 'create' }
  | { action: 'edit' | 'publish' | 'replace' | 'cancel'; entry: TimetableEntry };
export type Tools = { publish: boolean; open: (change: Change) => void } | null;

export const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
export const clock = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':');
export const timeRange = (slot: Pick<SlotDto, 'startMin' | 'endMin'>) =>
  `${clock(slot.startMin)}–${clock(slot.endMin)}`;
export const dateLabel = (date: string, year = true) =>
  new Date(date).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    ...(year && { year: 'numeric' }),
  });
export function weekOf(date: string) {
  const day = parseCampusDate(date);
  return day.subtract({ days: day.dayOfWeek - 1 });
}

export function Badge({ entry }: { entry: TimetableEntry }) {
  const draft = entry.status === 'DRAFT';
  const Icon = draft ? FilePenLine : CheckCircle2;
  return (
    <span
      className={`slot-badge inline-flex items-center gap-1 rounded-full whitespace-nowrap px-2 py-1 text-[11px] font-semibold ${draft ? 'bg-[light-dark(#fef0cd,#422f0c)] text-[light-dark(#845000,#ffda85)]' : 'bg-action/10 text-action'}`}
    >
      <Icon size={13} aria-hidden />
      {entry.status}
    </span>
  );
}

export function SlotActions({ entry, tools }: { entry: TimetableEntry; tools: Tools }) {
  if (!tools || (!tools.publish && entry.status !== 'DRAFT')) return null;
  const actions =
    entry.status === 'DRAFT' ? (['edit', 'publish'] as const) : (['replace', 'cancel'] as const);
  return (
    <div className="flex flex-wrap items-center gap-x-2 print:hidden">
      {actions.map((action) => {
        if (!tools.publish && action !== 'edit') return null;
        const label = { edit: 'Edit', publish: 'Publish', replace: 'Replace', cancel: 'Cancel' }[
          action
        ];
        return (
          <button
            type="button"
            key={action}
            title={`${label} ${entry.courseCode} · ${entry.section}, ${timeRange(entry)}`}
            className={`text-link text-[13px] ${action === 'cancel' ? 'text-danger' : ''}`}
            onClick={() => {
              tools.open({ action, entry });
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
