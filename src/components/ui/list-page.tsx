'use client';

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Ellipsis, Search, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState, ErrorState, LoadingSkeleton } from './feedback';

type Paging = { page: number; pageSize: number; sort: string; q: string };
export type Column<T> = {
  label: string;
  field?: string;
  compactLabel?: string;
  width?: string;
  cell: (row: T) => ReactNode;
};
type Props<T> = {
  title: string;
  heading?: string;
  sections?: ReactNode;
  filterCount?: 1 | 2 | 3;
  description: string;
  breadcrumbs: { href: string; label: string }[];
  primary: ReactNode;
  query: Paging;
  update: (change: Partial<Paging>) => void;
  filters: ReactNode;
  chips: { label: string; remove: () => void }[];
  clear: () => void;
  placeholder: string;
  rows: T[];
  total: number;
  singular: string;
  columns: Column<T>[];
  loading: boolean;
  error: unknown;
  retry: () => void;
  name: (row: T) => string;
  open: (row: T) => void;
  summary: (row: T) => ReactNode;
};

export function ListPage<T extends { id: string }>({
  title,
  heading = title,
  sections,
  filterCount = 3,
  description,
  breadcrumbs,
  primary,
  query,
  update,
  filters,
  chips,
  clear,
  placeholder,
  rows,
  total,
  singular,
  columns,
  loading,
  error,
  retry,
  name,
  open,
  summary,
}: Props<T>) {
  const { page, pageSize, q, sort } = query;
  const [search, setSearch] = useState(q);
  const first = (page - 1) * pageSize;
  const pages = Math.ceil(total / pageSize);
  const plural = title.toLowerCase();
  const filterGrid = {
    1: 'md:grid-cols-[1fr_180px]',
    2: 'md:grid-cols-[minmax(180px,1fr)_minmax(140px,220px)_150px]',
    3: 'md:grid-cols-3 lg:grid-cols-[minmax(180px,1fr)_140px_190px_150px]',
  };
  useEffect(() => {
    if (search.trim() === q) return;
    const timer = setTimeout(() => {
      update({ q: search.trim(), page: 1 });
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [search, q, update]);
  function reset() {
    setSearch('');
    clear();
  }
  const Arrow = sort.startsWith('-') ? ArrowDown : ArrowUp;
  function menu(row: T) {
    return (
      <button
        type="button"
        className="icon-button"
        aria-label={`Actions for ${name(row)}`}
        aria-haspopup="dialog"
        onClick={() => {
          open(row);
        }}
      >
        <Ellipsis size={20} />
      </button>
    );
  }
  return (
    <>
      <nav
        aria-label="Breadcrumb"
        className="-mt-3 mb-2 flex items-center gap-2 text-sm text-muted"
      >
        {breadcrumbs.map((crumb) => (
          <span key={crumb.href} className="inline-flex items-center gap-2">
            <Link href={crumb.href} className="text-link inline-flex items-center">
              {crumb.label}
            </Link>
            <ChevronRight size={14} />
          </span>
        ))}
        <span aria-current="page">{heading}</span>
      </nav>
      <div className="mb-6 grid grid-cols-[1fr_auto] items-center gap-y-1">
        <h1 className="heading max-md:text-2xl">{heading}</h1>
        <p className="col-span-2 col-start-1 row-start-2 text-sm text-muted md:col-span-1">
          {description}
        </p>
        <div className="col-start-2 row-start-1 md:row-span-2 md:row-start-1">{primary}</div>
      </div>
      <section className="panel" aria-label={`${title} list`}>
        {sections}
        <div className={`grid items-center gap-3 p-4 print:hidden ${filterGrid[filterCount]}`}>
          <div
            className={`relative flex min-w-0 items-center ${filterCount === 3 ? 'md:max-lg:col-span-3' : ''}`}
          >
            <Search className="pointer-events-none absolute left-3 text-muted" size={18} />
            <input
              className="control pl-10"
              type="search"
              placeholder={placeholder}
              aria-label={`Search ${plural}`}
              value={search}
              maxLength={100}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
            />
          </div>
          {filters}
        </div>
        <div className="flex min-h-11 flex-wrap items-center gap-x-3 px-4 pb-2 text-sm text-muted md:px-5">
          <p role="status" className="mr-auto">
            {loading
              ? `Loading ${plural}…`
              : !error && `${total.toLocaleString('en')} ${total === 1 ? singular : plural}`}
          </p>
          <select
            className="control w-auto max-w-44 md:hidden"
            aria-label={`Sort ${plural}`}
            value={sort}
            onChange={(event) => {
              update({ sort: event.target.value });
            }}
          >
            {columns.flatMap(({ field, label }) =>
              field
                ? [
                    <option key={field} value={field}>
                      {label} ↑
                    </option>,
                    <option key={`-${field}`} value={`-${field}`}>
                      {label} ↓
                    </option>,
                  ]
                : [],
            )}
          </select>
          {chips.map((chip) => (
            <button
              type="button"
              key={chip.label}
              onClick={chip.remove}
              className="min-h-11 min-w-11 cursor-pointer"
              aria-label={`Remove ${chip.label}`}
            >
              <span className="inline-flex items-center gap-2 rounded-full bg-action/10 px-3 py-1 text-xs font-medium wrap-anywhere text-action">
                {chip.label}
                <X size={14} />
              </span>
            </button>
          ))}
          {(search || chips.length > 0) && (
            <button type="button" className="text-link" onClick={reset}>
              Clear filters
            </button>
          )}
        </div>
        {error ? (
          <ErrorState error={error} retry={retry} />
        ) : loading ? (
          <LoadingSkeleton list />
        ) : !rows.length ? (
          <EmptyState
            title={`No ${plural} found`}
            action={
              <button type="button" className="secondary mt-2" onClick={reset}>
                Show all {plural}
              </button>
            }
          >
            Try a different search or clear your filters.
          </EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line border-t border-line md:hidden print:hidden">
              {rows.map((row) => (
                <li key={row.id} className="flex gap-1 py-3 pr-2 pl-4 text-sm">
                  <button
                    type="button"
                    className="min-w-0 flex-1 cursor-pointer text-left"
                    aria-haspopup="dialog"
                    aria-label={`Details for ${name(row)}`}
                    onClick={() => {
                      open(row);
                    }}
                  >
                    {summary(row)}
                  </button>
                  {menu(row)}
                </li>
              ))}
            </ul>
            <table
              className="hidden w-full table-fixed text-left text-sm md:table print:table"
              aria-label={title}
            >
              <thead className="border-y border-line bg-canvas text-xs text-muted">
                <tr>
                  {columns.map(({ field, label, compactLabel, width }) => {
                    const active = sort.replace(/^-/, '') === field;
                    return (
                      <th
                        scope="col"
                        key={label}
                        aria-sort={
                          active ? (sort.startsWith('-') ? 'descending' : 'ascending') : undefined
                        }
                        className={`px-2 font-semibold first:pl-5 ${width ?? ''}`}
                      >
                        {field ? (
                          <button
                            type="button"
                            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1 text-left hover:text-action"
                            onClick={() => {
                              update({ sort: sort === field ? `-${field}` : field });
                            }}
                          >
                            {label}
                            {active && <Arrow size={14} />}
                          </button>
                        ) : compactLabel ? (
                          <>
                            <span className="md:max-lg:sr-only">{label}</span>
                            <span aria-hidden className="hidden md:max-lg:inline">
                              {compactLabel}
                            </span>
                          </>
                        ) : (
                          label
                        )}
                        {field && <span className="hidden print:inline">{label}</span>}
                      </th>
                    );
                  })}
                  <th scope="col" className="w-16 print:hidden">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-canvas/50">
                    {columns.map(({ label, cell }) => (
                      <td key={label} className="px-2 py-3 wrap-anywhere first:pl-5">
                        {cell(row)}
                      </td>
                    ))}
                    <td className="px-2 print:hidden">{menu(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <nav
              aria-label={`${title} pagination`}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-muted"
            >
              <label className="flex items-center gap-2">
                Rows per page
                <select
                  className="control w-auto"
                  value={pageSize}
                  onChange={(event) => {
                    update({ pageSize: Number(event.target.value) });
                  }}
                >
                  {[...new Set([10, 25, 50, 100, pageSize])].map((size) => (
                    <option key={size}>{size}</option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2 md:gap-3">
                <span>
                  {first + 1}–{Math.min(total, first + pageSize)} of {total}
                </span>
                <button
                  type="button"
                  className="secondary size-11 p-0 disabled:cursor-default"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => {
                    update({ page: page - 1 });
                  }}
                >
                  <ChevronLeft size={18} />
                </button>
                <span>
                  Page {page} of {pages}
                </span>
                <button
                  type="button"
                  className="secondary size-11 p-0 disabled:cursor-default"
                  aria-label="Next page"
                  disabled={page >= pages}
                  onClick={() => {
                    update({ page: page + 1 });
                  }}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            </nav>
          </>
        )}
      </section>
    </>
  );
}
