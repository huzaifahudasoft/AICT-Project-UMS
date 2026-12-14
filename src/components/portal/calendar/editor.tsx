import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { Field, FormActions, useUnsaved } from '@/components/ui/form';
import { api, messageOf, RequestError, single } from '@/lib/auth/client';
import { isoWeekday } from '@/lib/time';
import { slot, slotRequest, type SlotDto, type TimetableEntry } from '@/modules/calendar/dto';
import { course, room } from '@/modules/catalog/dto';
import { offering } from '@/modules/terms/dto';
import { useOptions } from '../options';
import { useAccount } from '../shell';
import { clock, dateLabel, timeRange, weekdays, type Change, type Term } from './slot';

const minutes = (time: string) =>
  time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : NaN;
const form = z
  .object({
    offeringId: z.string().min(1, 'Select an offering.'),
    roomId: z.string().min(1, 'Select a room.'),
    kind: z.enum(['CLASS', 'MIDTERM', 'FINAL']),
    startMin: z.string().min(1, 'Enter a start time.').transform(minutes),
    endMin: z.string().min(1, 'Enter an end time.').transform(minutes),
    weekday: z.string(),
    effectiveFrom: z.string(),
    effectiveTo: z.string(),
    date: z.string(),
  })
  .transform(({ kind, weekday, effectiveFrom, effectiveTo, date, ...base }) =>
    kind === 'CLASS'
      ? { ...base, kind, weekday: Number(weekday), effectiveFrom, effectiveTo }
      : { ...base, kind, date },
  )
  .pipe(slotRequest);
type Draft = z.input<typeof form>;

const conflicts: Record<string, string> = {
  ROOM_CONFLICT: 'Room conflict',
  TEACHER_CONFLICT: 'Teacher conflict',
  SECTION_CONFLICT: 'Section conflict',
  STUDENT_CONFLICT: 'Student conflict',
  ROOM_CAPACITY: 'Insufficient room capacity',
  DUPLICATE_EXAM: 'Duplicate exam for this section',
};

function Failure({ error }: { error: Error | null }) {
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  if (!error) return null;
  const conflict =
    error instanceof RequestError && error.status === 409 && error.code === 'SCHEDULE_CONFLICT'
      ? error.fields
      : null;
  return (
    <div ref={alert} role="alert" className="feedback mt-4 border-l-4 border-danger">
      {conflict ? (
        <>
          <strong className="flex items-center gap-2">
            <TriangleAlert size={17} aria-hidden />
            {conflicts[conflict.conflictType ?? ''] ?? 'Schedule conflict'}
          </strong>
          <p className="mt-1 font-medium">
            <time dateTime={conflict.date}>{conflict.date}</time> · {conflict.timeRange}
          </p>
          <p>The published schedule is unchanged.</p>
        </>
      ) : (
        messageOf(error)
      )}
    </div>
  );
}

function Occupancy({
  entries,
  draft,
  teacherId,
  exclude,
}: {
  entries: TimetableEntry[];
  draft: Draft;
  teacherId: string | undefined;
  exclude: string | undefined;
}) {
  const start = minutes(draft.startMin);
  const end = minutes(draft.endMin);
  const matches = entries
    .flatMap((entry) => {
      if (entry.status !== 'PUBLISHED' || entry.id === exclude) return [];
      const teacher = entry.teacherId === teacherId;
      const room = entry.roomId === draft.roomId;
      if (!teacher && !room) return [];
      const overlap =
        start < end &&
        start < entry.endMin &&
        end > entry.startMin &&
        entry.occurrences.some((date) =>
          draft.kind === 'CLASS'
            ? date >= draft.effectiveFrom &&
              date <= draft.effectiveTo &&
              isoWeekday(date) === Number(draft.weekday)
            : date === draft.date,
        );
      return [
        {
          entry,
          overlap,
          resource: teacher && room ? 'Room & teacher' : teacher ? 'Teacher' : 'Room',
        },
      ];
    })
    .sort((a, b) => Number(b.overlap) - Number(a.overlap));
  return (
    <section
      aria-label="Published occupancy"
      className="mt-4 rounded-lg bg-canvas p-3 text-xs text-muted"
    >
      <h3 className="mb-1 text-[13px] font-semibold text-ink">Published occupancy</h3>
      {matches.length ? (
        <ul className="max-h-32 divide-y divide-line overflow-y-auto" tabIndex={0}>
          {matches.map(({ entry, resource, overlap }) => (
            <li
              key={entry.id}
              className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2 ${overlap ? 'font-semibold text-danger' : ''}`}
            >
              <span>
                {resource} · {entry.courseCode} · {entry.section} · {entry.roomCode}
              </span>
              <span>
                {entry.kind === 'CLASS' ? weekdays[entry.weekday - 1] : dateLabel(entry.date)} ·{' '}
                {timeRange(entry)}
              </span>
              {overlap && (
                <span className="inline-flex items-center gap-1">
                  <TriangleAlert size={13} aria-hidden />
                  Overlap
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {teacherId || draft.roomId
            ? 'No other published bookings on this calendar.'
            : 'Select an offering or room to check teacher and room times.'}
        </p>
      )}
    </section>
  );
}

type Props = {
  term: Term;
  entries: TimetableEntry[];
  change: Change;
  date: string;
  exams: boolean;
  close: () => void;
  saved: (slot: SlotDto) => void;
};

export function SlotDialog({ change, close, saved, ...props }: Props) {
  const { auth } = useAccount();
  const { action } = change;
  const entry = change.action === 'create' ? undefined : change.entry;
  const { mutate, isPending, error, reset } = useMutation({
    mutationFn: async (body: object) => {
      const path = entry ? `calendar/slots/${entry.id}` : 'calendar/slots';
      const endpoint = action === 'create' || action === 'edit' ? path : `${path}/${action}`;
      const { data } = await api(endpoint, single(slot), {
        method: action === 'edit' ? 'PATCH' : 'POST',
        auth,
        body,
        ...(entry && { version: entry.version }),
      });
      return data;
    },
    onSuccess: saved,
  });
  if (entry && (action === 'publish' || action === 'cancel')) {
    const cancel = action === 'cancel';
    return (
      <ConfirmDialog
        title={cancel ? 'Cancel slot' : 'Publish slot'}
        close={close}
        busy={isPending}
        confirm={() => {
          mutate({});
        }}
        danger={cancel}
      >
        <p className="font-semibold">
          {entry.courseCode} · Section {entry.section} · {entry.roomCode}
        </p>
        <p className="mt-1 text-sm text-muted">
          {entry.kind === 'CLASS'
            ? `${weekdays[entry.weekday - 1] ?? ''}, ${dateLabel(entry.effectiveFrom)} – ${dateLabel(entry.effectiveTo)}`
            : `${entry.kind} · ${dateLabel(entry.date)}`}{' '}
          · {timeRange(entry)} ({props.term.timezone})
        </p>
        <p className="mt-4 text-sm">
          {cancel
            ? 'Remove this slot from the published schedule?'
            : 'Release this slot to the calendar?'}{' '}
          The assigned teacher and enrolled students will be notified.
        </p>
        <Failure error={error} />
      </ConfirmDialog>
    );
  }
  return (
    <Editor
      {...props}
      close={close}
      entry={entry}
      pending={isPending}
      save={(body) => {
        mutate(body);
      }}
      error={error}
      clear={reset}
    />
  );
}

function Editor({
  term,
  entries,
  entry,
  date,
  exams,
  close,
  save,
  pending,
  error,
  clear,
}: Omit<Props, 'change' | 'saved'> & {
  entry: TimetableEntry | undefined;
  pending: boolean;
  error: Error | null;
  clear: () => void;
  save: (body: z.output<typeof form>) => void;
}) {
  const replace = entry?.status === 'PUBLISHED';
  const defaults: Draft = {
    offeringId: entry?.offeringId ?? '',
    roomId: entry?.roomId ?? '',
    kind: entry?.kind ?? (exams ? 'MIDTERM' : 'CLASS'),
    weekday: String(entry?.kind === 'CLASS' ? entry.weekday : isoWeekday(date)),
    effectiveFrom: entry?.kind === 'CLASS' ? entry.effectiveFrom : term.startDate,
    effectiveTo: entry?.kind === 'CLASS' ? entry.effectiveTo : term.endDate,
    date: entry && entry.kind !== 'CLASS' ? entry.date : date,
    startMin: clock(entry?.startMin ?? 540),
    endMin: clock(entry?.endMin ?? 600),
  };
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm({ defaultValues: defaults, resolver: zodResolver(form) });
  const draft = { ...defaults, ...useWatch({ control }) };
  const sections = useOptions(`offerings?termId=${term.id}`, offering);
  const rooms = useOptions('rooms', room);
  const courses = useOptions('courses?status=ACTIVE', course);
  const sources = [sections, rooms, courses];
  const failed = sources.find((q) => q.error);
  const choices = sections.data?.filter((s) => s.status !== 'ARCHIVED') ?? [];
  const selected = choices.find((s) => s.id === draft.offeringId);
  const bounds = { min: term.startDate, max: term.endDate };
  const fields = error instanceof RequestError && error.status === 422 ? error.fields : {};
  const problem = (key: keyof Draft) => errors[key]?.message ?? fields[key];
  const controlProps = (key: keyof Draft) => ({
    ...register(key),
    className: 'control',
    required: true,
    'aria-invalid': Boolean(problem(key)),
  });
  useUnsaved(isDirty && !pending);
  function dismiss() {
    if (!isDirty || window.confirm('Discard unsaved changes to this slot?')) close();
  }
  return (
    <Dialog
      title={replace ? 'Replace Published Slot' : entry ? 'Edit Draft Slot' : 'Create Draft Slot'}
      busy={pending}
      close={dismiss}
    >
      {failed ? (
        <ErrorState error={failed.error} retry={() => void failed.refetch()} />
      ) : sources.some((q) => q.isLoading) ? (
        <LoadingSkeleton list />
      ) : !choices.length || !rooms.data?.length ? (
        <EmptyState title="No scheduling options">
          An offering and an active room are required in order to schedule a slot.
        </EmptyState>
      ) : (
        <form
          noValidate
          onSubmit={(event) => void handleSubmit(save)(event)}
          onChange={() => {
            if (error) clear();
          }}
        >
          <p className="mb-4 text-sm text-muted">
            {term.code} · {term.timezone}
            {entry && ` · Version ${String(entry.version)}`}
          </p>
          <fieldset disabled={pending} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Offering" error={problem('offeringId')}>
                <select {...controlProps('offeringId')} disabled={replace}>
                  <option value="">Select offering</option>
                  {choices.map((section) => {
                    const subject = courses.data?.find((c) => c.id === section.courseId);
                    return (
                      <option key={section.id} value={section.id}>
                        {subject?.code} · Section {section.section} · {subject?.title}
                      </option>
                    );
                  })}
                </select>
              </Field>
            </div>
            <Field label="Room" error={problem('roomId')}>
              <select {...controlProps('roomId')}>
                <option value="">Select room</option>
                {rooms.data.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} · {r.capacity} seats
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Kind" error={problem('kind')}>
              <select {...controlProps('kind')}>
                <option value="CLASS">CLASS</option>
                <option value="MIDTERM">MIDTERM</option>
                <option value="FINAL">FINAL</option>
              </select>
            </Field>
            {draft.kind === 'CLASS' ? (
              <>
                <div className="sm:col-span-2">
                  <Field label="Weekday" error={problem('weekday')}>
                    <select {...controlProps('weekday')}>
                      {weekdays.map((name, index) => (
                        <option key={name} value={index + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="Effective from" error={problem('effectiveFrom')}>
                  <input type="date" {...bounds} {...controlProps('effectiveFrom')} />
                </Field>
                <Field label="Effective to" error={problem('effectiveTo')}>
                  <input type="date" {...bounds} {...controlProps('effectiveTo')} />
                </Field>
              </>
            ) : (
              <div className="sm:col-span-2">
                <Field label="Exam date" error={problem('date')}>
                  <input type="date" {...bounds} {...controlProps('date')} />
                </Field>
              </div>
            )}
            <Field label="Start time" error={problem('startMin')}>
              <input type="time" {...controlProps('startMin')} />
            </Field>
            <Field label="End time" error={problem('endMin')}>
              <input type="time" {...controlProps('endMin')} />
            </Field>
          </fieldset>
          <Occupancy
            entries={entries}
            draft={draft}
            teacherId={selected?.teacherId}
            exclude={entry?.id}
          />
          {replace && (
            <p className="mt-3 text-sm text-muted">
              This publishes a new version immediately. Start after any meetings with saved
              attendance.
            </p>
          )}
          <Failure error={error} />
          <FormActions
            submit={replace ? 'Publish replacement' : 'Save draft'}
            close={dismiss}
            busy={pending}
          />
        </form>
      )}
    </Dialog>
  );
}
