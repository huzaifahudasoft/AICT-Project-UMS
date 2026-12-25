'use client';

import { useId, useState, type ReactNode } from 'react';

type Tab = { label: string; content: ReactNode };
export function RecordPage({
  title,
  subtitle,
  status,
  overview,
  tabs = [],
  history,
  showHistory = false,
}: {
  title: string;
  subtitle: ReactNode;
  status: ReactNode;
  overview: ReactNode;
  tabs?: Tab[];
  history?: ReactNode;
  showHistory?: boolean;
}) {
  const id = useId();
  const views = [{ label: 'Overview', content: overview }, ...tabs];
  if (history) views.push({ label: 'History', content: history });
  const [selected, setSelected] = useState(showHistory ? views.length - 1 : 0);
  return (
    <section className="min-w-0 wrap-anywhere">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">{title}</h3>
          <div className="text-sm text-muted">{subtitle}</div>
        </div>
        {status}
      </header>
      {views.length === 1 ? (
        overview
      ) : (
        <>
          <div
            className="mb-4 flex flex-wrap gap-4 border-b border-line"
            role="tablist"
            aria-label={title}
          >
            {views.map(({ label }, i) => (
              <button
                type="button"
                className="min-h-11 min-w-11 cursor-pointer border-b-2 border-transparent text-sm font-medium text-muted aria-selected:border-action aria-selected:text-action"
                role="tab"
                key={label}
                id={`${id}-${String(i)}`}
                aria-selected={selected === i}
                aria-controls={`${id}-panel`}
                tabIndex={selected === i ? 0 : -1}
                onClick={() => {
                  setSelected(i);
                }}
                onKeyDown={(event) => {
                  const keys: Record<string, number> = {
                    ArrowRight: (i + 1) % views.length,
                    ArrowLeft: (i + views.length - 1) % views.length,
                    Home: 0,
                    End: views.length - 1,
                  };
                  const next = keys[event.key];
                  if (next === undefined) return;
                  event.preventDefault();
                  setSelected(next);
                  document.getElementById(`${id}-${String(next)}`)?.focus();
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`${id}-panel`}
            aria-labelledby={`${id}-${String(selected)}`}
            tabIndex={0}
          >
            {views[selected]?.content}
          </div>
        </>
      )}
    </section>
  );
}
