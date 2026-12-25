'use client';
import { Printer } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import type { Transcript } from './types';
export function TranscriptView({ data }: { data: Transcript }) {
  return (
    <article className="transcript grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="hidden text-sm print:block">UMS</p>
          <h2 className="subheading">Official Transcript</h2>
          <p className="mt-1 text-sm text-muted">
            {data.fullName} · {data.rollOrEmpId}
          </p>
        </div>
        <button
          className="secondary print:hidden"
          type="button"
          onClick={() => {
            window.print();
          }}
        >
          <Printer size={16} /> Print transcript
        </button>
      </div>
      <div className="panel p-4">
        <p className="text-sm text-muted">Cumulative GPA · {data.credits} published credits</p>
        <strong className="text-2xl">{data.cgpa}</strong>
      </div>
      {!data.terms.length && (
        <div className="panel">
          <EmptyState title="No published results">
            Published course results will appear here.
          </EmptyState>
        </div>
      )}
      {data.terms.map((term) => (
        <section key={term.termId} className="panel p-4 sm:p-5">
          {term.results.length ? (
            <>
              <ul className="mt-3 grid gap-3 md:hidden print:hidden">
                {term.results.map((r) => (
                  <li key={r.id} className="rounded-xl border border-line p-4 wrap-anywhere">
                    <p className="font-semibold">{r.courseTitle}</p>
                    <p className="mt-1 text-sm text-muted">{r.courseCode}</p>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <dt className="text-muted">Credits</dt>
                        <dd>{r.credits}</dd>
                      </div>
                      <div>
                        <dt className="text-muted">Total</dt>
                        <dd>{r.total}</dd>
                      </div>
                      <div>
                        <dt className="text-muted">Grade</dt>
                        <dd>{r.letter}</dd>
                      </div>
                      <div>
                        <dt className="text-muted">Points</dt>
                        <dd>{r.points}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
              <div className="mt-3 hidden max-w-full overflow-x-auto md:block print:block">
                <table className="data-table min-w-[500px]" aria-label={`${term.termCode} results`}>
                  <thead>
                    <tr>
                      <th scope="col">Course</th>
                      <th scope="col">Credits</th>
                      <th scope="col">Total</th>
                      <th scope="col">Grade</th>
                      <th scope="col">Points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {term.results.map((r) => (
                      <tr key={r.id}>
                        <th scope="row" className="text-left">
                          {r.courseCode} · {r.courseTitle}
                        </th>
                        <td>{r.credits}</td>
                        <td>{r.total}</td>
                        <td>{r.letter}</td>
                        <td>{r.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted">No published results in this term.</p>
          )}
          {term.results.map((r) => (
            <details key={r.id} className="mt-3 rounded-lg border border-line p-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
                {r.courseCode} component breakdown
              </summary>
              <ul className="mt-2 grid gap-1 text-sm">
                {r.items.map((i) => (
                  <li key={i.key}>
                    {i.name}: {i.score} / {i.maximum} · {i.weight}%
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </section>
      ))}
    </article>
  );
}
