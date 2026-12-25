'use client';

import { useQuery } from '@tanstack/react-query';
import { Archive, Check, CircleOff, UserPlus, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { Avatar, useAccount } from '@/components/portal/shell';
import { StatusBadge } from '@/components/ui/feedback';
import { ListPage, type Column } from '@/components/ui/list-page';
import { roles } from '@/lib/auth';
import { api } from '@/lib/auth/client';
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
  ACTIVE: { label: 'Active', icon: Check, tone: 'good' },
  SUSPENDED: { label: 'Suspended', icon: CircleOff, tone: 'danger' },
  ARCHIVED: { label: 'Archived', icon: Archive, tone: 'neutral' },
} as const;
const badge = {
  ADMIN: 'bg-violet-500/12',
  TEACHER: 'bg-blue-500/12',
  STUDENT: 'bg-cyan-500/12',
  STAFF: 'bg-amber-500/15',
};
function statusOf(row: DirectoryEntry) {
  const { icon, tone, label } = state[row.status];
  return (
    <StatusBadge icon={icon} tone={tone}>
      {label}
    </StatusBadge>
  );
}

export function Directory({
  initial,
  options,
  create,
  programId,
}: {
  initial: UserSearch;
  options: DirectoryOptions;
  create: boolean;
  programId: string;
}) {
  const { auth, user } = useAccount();
  const [filters, setFilters] = useState(initial);
  const [program, setProgram] = useState(programId);
  const [target, setTarget] = useState<DirectoryEntry | 'new' | null>(create ? 'new' : null);
  const [notice, setNotice] = useState('');
  const { role, status, departmentId } = filters;
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['users', user.id, user.role, filters],
    queryFn: ({ signal }) => api(`users${directoryQuery(filters, true)}`, list, { auth, signal }),
  });
  useEffect(() => {
    window.history.replaceState(null, '', `/admin/people${directoryQuery(filters)}`);
  }, [filters]);
  const update = useCallback((patch: Partial<UserSearch>) => {
    setFilters((prev) => ({ ...prev, page: 1, ...patch }));
  }, []);
  function done(result: string) {
    setNotice(result);
    for (const key of ['users', 'dashboard'])
      void auth.cache?.invalidateQueries({ queryKey: [key] });
  }
  function identity(row: DirectoryEntry) {
    return (
      <span className="flex items-center gap-3">
        <span className="md:max-lg:hidden">
          <Avatar name={row.fullName} />
        </span>
        <span className="min-w-0 wrap-anywhere">
          <span className="font-semibold">{row.fullName}</span>
          {row.id === user.id ? ' (you)' : ''}
          <span className="mt-0.5 block text-[13px] text-muted md:max-lg:text-xs">{row.email}</span>
        </span>
      </span>
    );
  }
  const department = (id: string | null | undefined) =>
    options.departments.find((d) => d.id === id);
  const columns: Column<DirectoryEntry>[] = [
    { field: 'fullName', label: 'Name', width: 'w-[31%]', cell: identity },
    {
      field: 'rollOrEmpId',
      label: 'Roll / employee ID',
      width: 'md:max-lg:w-[21%]',
      cell: (row) => <span className="font-medium md:max-lg:text-xs">{row.rollOrEmpId}</span>,
    },
    {
      field: 'role',
      label: 'Role',
      width: 'w-[13%]',
      cell: (row) => (
        <span className={`rounded-md px-2 py-1 text-xs font-medium ${badge[row.role]}`}>
          {roleLabels[row.role]}
        </span>
      ),
    },
    {
      label: 'Department',
      compactLabel: 'Dept.',
      width: 'md:max-lg:w-[10%]',
      cell: (row) => {
        const dept = department(row.departmentId);
        return (
          <span className="text-muted">
            <span className="md:max-lg:hidden">{dept?.name ?? '—'}</span>
            <span className="hidden md:max-lg:inline" title={dept?.name}>
              {dept?.code ?? '—'}
            </span>
          </span>
        );
      },
    },
    { field: 'status', label: 'Status', cell: statusOf },
  ];
  const chips = [];
  if (role)
    chips.push({
      label: roleLabels[role],
      remove: () => {
        update({ role: undefined });
      },
    });
  if (departmentId)
    chips.push({
      label: department(departmentId)?.name ?? 'Department',
      remove: () => {
        update({ departmentId: undefined });
      },
    });
  if (status)
    chips.push({
      label: state[status].label,
      remove: () => {
        update({ status: undefined });
      },
    });
  return (
    <>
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
      <ListPage
        title="People"
        singular="person"
        description="Manage university accounts and sign-in access."
        breadcrumbs={[{ label: 'Admin portal', href: '/admin' }]}
        primary={
          <button
            type="button"
            className="primary"
            onClick={() => {
              setTarget('new');
            }}
          >
            <UserPlus size={18} /> Create user
          </button>
        }
        placeholder="Search name, email or ID"
        query={filters}
        update={update}
        chips={chips}
        clear={() => {
          setFilters(defaultSearch);
        }}
        filters={
          <>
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
          </>
        }
        error={error}
        loading={isLoading}
        retry={() => {
          void refetch();
        }}
        rows={data?.data ?? []}
        total={data?.meta.total ?? 0}
        columns={columns}
        name={(row) => row.fullName}
        open={setTarget}
        summary={(row) => (
          <>
            {identity(row)}
            <span className="mt-3 flex flex-wrap items-center gap-2 text-xs wrap-anywhere">
              {row.rollOrEmpId} · {roleLabels[row.role]}
              {statusOf(row)}
            </span>
          </>
        )}
      />
      {target && (
        <UserDialog
          target={target}
          initialRole={role ?? 'STUDENT'}
          initialProgram={program}
          options={options}
          close={() => {
            setProgram('');
            setTarget(null);
          }}
          done={done}
        />
      )}
    </>
  );
}
