import { FileText, Printer } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import type { TimetableEntry } from '@/modules/calendar/dto';
import { Badge, dateLabel, SlotActions, timeRange, type Tools } from './slot';

export function Datesheet({ entries, tools }: { entries: TimetableEntry[]; tools: Tools }) {
  const actions = tools && (tools.publish || entries.some((e) => e.status === 'DRAFT'));
  return (
    <>
      <div className="section-head max-sm:px-4 print:px-0">
        <h2 className="text-sm font-semibold text-muted print:text-lg print:text-ink">
          <span className="print:hidden">
            {entries.length} {entries.length === 1 ? 'exam' : 'exams'} · Full term
          </span>
          <span className="hidden print:inline">Midterm / Final Datesheet</span>
        </h2>
        <button
          type="button"
          className="secondary px-3 max-sm:text-xs"
          disabled={!entries.length}
          onClick={() => {
            window.print();
          }}
        >
          <Printer size={16} aria-hidden />
          Print Datesheet
        </button>
      </div>
      {entries.length ? (
        <table aria-label="Midterm / Final Datesheet" className="datesheet data-table">
          <thead>
            <tr>
              <th scope="col">Exam</th>
              <th scope="col">Course &amp; section</th>
              <th scope="col">Date</th>
              <th scope="col">Time</th>
              <th scope="col">Room</th>
              <th scope="col">Status</th>
              {actions && (
                <th scope="col" className="print:hidden">
                  Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="text-xs font-semibold tracking-wide whitespace-nowrap text-action">
                  {entry.kind}
                </td>
                <th scope="row">
                  {entry.courseCode} · Section {entry.section}
                  <span className="mt-1 block text-xs font-normal text-muted">
                    {entry.courseTitle}
                  </span>
                </th>
                <td>
                  <time dateTime={entry.effectiveFrom}>{dateLabel(entry.effectiveFrom)}</time>
                </td>
                <td className="whitespace-nowrap">{timeRange(entry)}</td>
                <td className="min-w-[4.25rem]">
                  <span className="hidden max-md:inline print:hidden">Room · </span>
                  {entry.roomCode}
                </td>
                <td>
                  <Badge entry={entry} />
                </td>
                {actions && (
                  <td className="print:hidden">
                    <SlotActions entry={entry} tools={tools} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="No exams scheduled" icon={FileText}>
          Midterm and final exams for the selected term will appear here.
        </EmptyState>
      )}
    </>
  );
}
