'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleOff,
  Ellipsis,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Avatar, useAccount } from '@/components/portal/shell';
import { roles } from '@/lib/auth';
import { api, messageOf, RequestError } from '@/lib/auth/client';
import { roleLabels } from '@/modules/auth/policy';
import {
  defaultSearch,
  directoryEntry,
  directoryQuery,
  statuses,
  type DirectoryEntry,
  type DirectoryOptions,
  type UserSearch,
} from '@/modules/users/dto';
import { UserDialog } from './user-dialog';

const list = z.object({
  data: directoryEntry.array(),
  meta: z.object({ page: z.number(), pageSize: z.number(), total: z.number() }),
});
const state = {
  ACTIVE: { label: 'Active', Icon: Check, color: 'bg-action/10 text-action' },
  SUSPENDED: { label: 'Suspended', Icon: CircleOff, color: 'bg-danger/10 text-danger' },
  ARCHIVED: { label: 'Archived', Icon: Archive, color: 'bg-canvas text-muted' },
};
const badge = {
  ADMIN: 'bg-violet-500/12',
  TEACHER: 'bg-blue-500/12',
  STUDENT: 'bg-cyan-500/12',
  STAFF: 'bg-amber-500/15',
};
const columns = [
  ['fullName', 'Name'],
  ['rollOrEmpId', 'Roll / employee ID'],
  ['role', 'Role'],
  ['', 'Department'],
  ['status', 'Status'],
] as const;

export function Directory({
  initial,
  options,
}: {
  initial: UserSearch;
  options: DirectoryOptions;
}) {
  const { auth, user } = useAccount();
  const [filters, setFilters] = useState(initial);
  const [search, setSearch] = useState(filters.q);
  const [target, setTarget] = useState<DirectoryEntry | 'new' | null>(null);
  const [notice, setNotice] = useState('');
  const { q, role, status, departmentId, sort, page, pageSize } = filters;
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['users', user.id, user.role, filters],
    queryFn: ({ signal }) => api(`users${directoryQuery(filters, true)}`, list, { auth, signal }),
  });
  const total = data?.meta.total ?? 0;
  const first = (page - 1) * pageSize;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (search.trim() === q) return;
    const timer = setTimeout(() => {
      setFilters((prev) => ({ ...prev, q: search.trim(), page: 1 }));
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [search, q]);
  useEffect(() => {
    window.history.replaceState(null, '', `/admin/people${directoryQuery(filters)}`);
  }, [filters]);
  function update(patch: Partial<UserSearch>) {
    setFilters((prev) => ({ ...prev, page: 1, ...patch }));
  }
  function clear() {
    setSearch('');
    setFilters(defaultSearch);
  }
  function done(result: string) {
    setNotice(result);
    void auth.cache?.invalidateQueries({ queryKey: ['users'] });
  }
  return (
    <>
      <div className="mb-6 grid grid-cols-[1fr_auto] items-center gap-y-1">
        <h1 className="heading">People</h1>
        <p className="col-span-2 text-sm text-muted sm:col-span-1">
          Manage university accounts and sign-in access.
        </p>
        <button
          type="button"
          className="primary col-start-2 row-start-1 sm:row-span-2 sm:row-start-1"
          onClick={() => {
            setTarget('new');
          }}
        >
          <UserPlus size={18} />
          Create user
        </button>
      </div>
      {notice && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-lg bg-action/10 pl-4 text-sm font-medium text-action"
        >
          <Check size={17} />
          <span className="flex-1 wrap-anywhere">{notice}</span>
          <button
            className="icon-button"
            onClick={() => {
              setNotice('');
            }}
            aria-label="Dismiss"
          >
            <X size={18} />
          </button>
        </div>
      )}
      <section className="panel" aria-label="User directory">
        <div className="grid items-center gap-3 p-4 md:grid-cols-3 lg:grid-cols-[minmax(210px,1fr)_140px_190px_150px]">
          <div className="relative flex items-center md:col-span-3 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3.5 text-muted" size={18} />
            <input
              className="control pl-10"
              type="search"
              placeholder="Search name, email or ID"
              aria-label="Search people"
              value={search}
              maxLength={100}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
            />
          </div>
          <select
            className="control"
            aria-label="Filter by role"
            value={role ?? ''}
            onChange={(event) => {
              update({ role: roles.find((r) => r === event.target.value) });
            }}
          >
            <option value="">All roles</option>
            {roles.map((key) => (
              <option key={key} value={key}>
                {roleLabels[key]}
              </option>
            ))}
          </select>
          <select
            className="control"
            aria-label="Filter by department"
            value={departmentId ?? ''}
            onChange={(event) => {
              update({ departmentId: event.target.value || undefined });
            }}
          >
            <option value="">All departments</option>
            {options.departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>
          <select
            className="control"
            aria-label="Filter by status"
            value={status ?? ''}
            onChange={(event) => {
              update({ status: statuses.find((s) => s === event.target.value) });
            }}
          >
            <option value="">All statuses</option>
            {statuses.map((key) => (
              <option key={key} value={key}>
                {state[key].label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 px-4 pb-1 sm:px-5 text-sm text-muted">
          <p role="status">
            {isLoading
              ? 'Loading people…'
              : !error && `${total.toLocaleString('en')} ${total === 1 ? 'person' : 'people'}`}
          </p>
          <select
            className="control w-auto max-w-44 md:hidden"
            aria-label="Sort people"
            value={sort}
            onChange={(event) => {
              update({ sort: event.target.value });
            }}
          >
            {columns
              .filter(([field]) => field)
              .flatMap(([field, label]) => [
                <option key={field} value={field}>
                  {label} ↑
                </option>,
                <option key={`-${field}`} value={`-${field}`}>
                  {label} ↓
                </option>,
              ])}
          </select>
          {(search || role || status || departmentId) && (
            <button type="button" className="text-link min-h-11" onClick={clear}>
              Clear filters
            </button>
          )}
        </div>
        {error ? (
          <div className="border-t border-line p-8 text-center" role="alert">
            <p className="mb-4 text-danger">{messageOf(error)}</p>
            {error instanceof RequestError && error.status === 403 ? (
              <p>Only administrators can view this directory.</p>
            ) : (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  void refetch();
                }}
              >
                Try again
              </button>
            )}
          </div>
        ) : isLoading ? (
          <div
            className="grid gap-5 border-t border-line p-5 motion-safe:animate-pulse"
            aria-hidden="true"
          >
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-11 rounded-lg bg-canvas" />
            ))}
          </div>
        ) : !data?.data.length ? (
          <div className="border-t border-line px-4 py-12 text-center">
            <Users size={30} className="mx-auto text-muted" />
            <h2 className="subheading mt-3">No people found</h2>
            <p className="mt-1 mb-5 text-sm text-muted">
              Try a different search or return to the full directory.
            </p>
            <button type="button" className="secondary" onClick={clear}>
              Show all people
            </button>
          </div>
        ) : (
          <>
            <table
              className="block w-full table-fixed text-left text-sm md:table"
              aria-label="People"
            >
              <thead className="hidden border-y border-line bg-canvas text-xs text-muted md:table-header-group">
                <tr>
                  {columns.map(([field, label]) => {
                    const active = sort.replace(/^-/, '') === field;
                    const Arrow = sort.startsWith('-') ? ArrowDown : ArrowUp;
                    return (
                      <th
                        scope="col"
                        key={label}
                        aria-sort={
                          active ? (sort.startsWith('-') ? 'descending' : 'ascending') : undefined
                        }
                        className="px-2 font-semibold first:w-[31%] first:pl-5 nth-3:w-[13%] md:max-lg:nth-2:w-[20%] md:max-lg:nth-4:w-[12%]"
                      >
                        {field ? (
                          <button
                            className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-left hover:text-action"
                            onClick={() => {
                              update({ sort: sort === field ? `-${field}` : field });
                            }}
                          >
                            {label}
                            {active && <Arrow size={14} />}
                          </button>
                        ) : (
                          label
                        )}
                      </th>
                    );
                  })}
                  <th scope="col" className="w-16">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-line border-t border-line md:table-row-group md:border-t-0">
                {data.data.map((entry) => {
                  const { Icon, color, label } = state[entry.status];
                  const department = options.departments.find((d) => d.id === entry.departmentId);
                  return (
                    <tr
                      key={entry.id}
                      className="relative grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-2 p-4 hover:bg-canvas/50 md:table-row md:p-0 md:[&>td]:px-2 md:[&>td]:py-3"
                    >
                      <td className="col-span-3 min-w-0 pr-10 md:pl-5!">
                        <div className="flex items-center gap-3">
                          <span className="md:max-lg:hidden">
                            <Avatar name={entry.fullName} />
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold wrap-anywhere">
                              {entry.fullName}
                              {entry.id === user.id && (
                                <span className="font-normal text-muted"> (you)</span>
                              )}
                            </p>
                            <p className="mt-0.5 text-[13px] wrap-anywhere text-muted">
                              {entry.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="font-medium wrap-anywhere md:max-lg:text-[13px]">
                        {entry.rollOrEmpId}
                      </td>
                      <td>
                        <span
                          className={`inline-flex rounded-md px-2 py-1 text-xs font-medium ${badge[entry.role]}`}
                        >
                          {roleLabels[entry.role]}
                        </span>
                      </td>
                      <td className="col-span-3 row-start-3 wrap-anywhere text-muted">
                        <span className="md:max-lg:hidden">{department?.name ?? '—'}</span>
                        <span className="hidden md:max-lg:inline" title={department?.name}>
                          {department?.code ?? '—'}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium ${color}`}
                        >
                          <Icon size={13} strokeWidth={2.5} />
                          {label}
                        </span>
                      </td>
                      <td className="absolute top-2.5 right-2 md:static">
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Actions for ${entry.fullName}`}
                          aria-haspopup="dialog"
                          onClick={() => {
                            setTarget(entry);
                          }}
                        >
                          <Ellipsis size={20} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-muted">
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
              <div className="flex items-center gap-3">
                <span>
                  {first + 1}–{Math.min(total, first + pageSize)} of {total}
                </span>
                <button
                  className="secondary size-11 p-0 disabled:cursor-default"
                  aria-label="Previous page"
                  onClick={() => {
                    update({ page: page - 1 });
                  }}
                  disabled={page <= 1}
                >
                  <ChevronLeft size={18} />
                </button>
                <span>
                  Page {page} of {pages}
                </span>
                <button
                  className="secondary size-11 p-0 disabled:cursor-default"
                  aria-label="Next page"
                  onClick={() => {
                    update({ page: page + 1 });
                  }}
                  disabled={page >= pages}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      {target && (
        <UserDialog
          target={target}
          options={options}
          close={() => {
            setTarget(null);
          }}
          done={done}
        />
      )}
    </>
  );
}
