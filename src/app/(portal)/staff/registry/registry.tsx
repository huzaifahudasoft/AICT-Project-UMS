'use client';

import { useQuery } from '@tanstack/react-query';
import { Archive, BookOpen, CircleOff, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { pageOf, useOptions } from '@/components/portal/options';
import { Avatar, useAccount } from '@/components/portal/shell';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, StatusBadge } from '@/components/ui/feedback';
import { ListPage } from '@/components/ui/list-page';
import { RecordPage } from '@/components/ui/record-page';
import { api } from '@/lib/auth/client';
import { program } from '@/modules/catalog/dto';
import {
  registryDefaults,
  registryQuery,
  registryStudent,
  type RegistrySearch,
  type RegistryStudent,
} from '@/modules/staff/dto';
import { statuses } from '@/modules/users/dto';

export function AccessDenied() {
  return (
    <div className="panel" role="alert">
      <EmptyState
        title="Access denied"
        icon={LockKeyhole}
        action={
          <Link className="secondary mt-2" href="/staff">
            Return to overview
          </Link>
        }
      >
        Your Staff account cannot view this registry. Contact your Admin to request access.
      </EmptyState>
    </div>
  );
}

const labels = { ACTIVE: 'Active', SUSPENDED: 'Suspended', ARCHIVED: 'Archived' };
function badge({ status }: RegistryStudent) {
  if (status === 'ACTIVE') return <StatusBadge tone="good">Active</StatusBadge>;
  return status === 'SUSPENDED' ? (
    <StatusBadge tone="danger" icon={CircleOff}>
      Suspended
    </StatusBadge>
  ) : (
    <StatusBadge icon={Archive}>Archived</StatusBadge>
  );
}
const list = pageOf(registryStudent);
const enrolled = (row: RegistryStudent) =>
  row.registrations.filter((r) => r.status === 'ENROLLED').length;
export function Registry({ initial }: { initial: RegistrySearch }) {
  const { user, auth, info } = useAccount();
  const active = info.terms.find((t) => t.status === 'ACTIVE');
  const enabled =
    user.role === 'STAFF' && !!user.departmentId && user.capabilities.includes('registry.read');
  const [query, setQuery] = useState(initial);
  const [id, setId] = useState('');
  const update = useCallback((patch: Partial<RegistrySearch>) => {
    setQuery((prev) => ({ ...prev, page: 1, ...patch }));
  }, []);
  useEffect(() => {
    window.history.replaceState(null, '', `/staff/registry${registryQuery(query)}`);
  }, [query]);
  const programs = useOptions('programs', program, enabled);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['registry', user.id, user.role, user.departmentId, active?.id, query],
    queryFn: ({ signal }) =>
      api(`registry/students${registryQuery(query, true)}`, list, { auth, signal }),
    enabled,
    gcTime: 0,
    refetchInterval: 60_000,
  });
  if (!enabled) return <AccessDenied />;
  const { programId, semesterNo, status } = query;
  const choices = programs.data ?? [];
  const degree = choices.find((p) => p.id === programId);
  const semesters = degree?.totalSemesters ?? Math.max(0, ...choices.map((p) => p.totalSemesters));
  const selected = data?.data.find((row) => row.id === id);
  const chips = [];
  if (programId)
    chips.push({
      label: degree?.code ?? 'Program',
      remove: () => {
        update({ programId: undefined });
      },
    });
  if (semesterNo)
    chips.push({
      label: `Semester ${String(semesterNo)}`,
      remove: () => {
        update({ semesterNo: undefined });
      },
    });
  if (status)
    chips.push({
      label: labels[status],
      remove: () => {
        update({ status: undefined });
      },
    });
  const term = active?.code ?? 'No active term';
  return (
    <>
      <ListPage
        title="Students"
        heading="Student registry"
        singular="student"
        description={`${info.department ?? 'My department'} · ${term}`}
        breadcrumbs={[{ label: 'Staff portal', href: '/staff' }]}
        primary={<StatusBadge icon={LockKeyhole}>Read only</StatusBadge>}
        query={query}
        update={update}
        clear={() => {
          setQuery(registryDefaults);
        }}
        chips={chips}
        placeholder="Search name or roll number"
        filters={
          <>
            <select
              aria-label="Filter by program"
              className="control"
              value={programId ?? ''}
              onChange={(e) => {
                update({ programId: e.target.value || undefined, semesterNo: undefined });
              }}
            >
              <option value="">All programs</option>
              {choices.map((p) => (
                <option key={p.id} value={p.id} title={p.name}>
                  {p.code}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by semester"
              className="control"
              value={semesterNo ?? ''}
              onChange={(e) => {
                update({ semesterNo: Number(e.target.value) || undefined });
              }}
            >
              <option value="">All semesters</option>
              {Array.from({ length: semesters }, (_, i) => (
                <option key={i} value={i + 1}>
                  Semester {i + 1}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              className="control"
              value={status ?? ''}
              onChange={(e) => {
                update({ status: statuses.find((s) => s === e.target.value) });
              }}
            >
              <option value="">All statuses</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {labels[s]}
                </option>
              ))}
            </select>
          </>
        }
        columns={[
          {
            field: 'fullName',
            label: 'Name',
            cell: (row) => (
              <button
                type="button"
                className="text-link flex items-center gap-3 text-left wrap-anywhere"
                aria-haspopup="dialog"
                onClick={() => {
                  setId(row.id);
                }}
              >
                <span className="md:max-lg:hidden">
                  <Avatar name={row.fullName} />
                </span>
                {row.fullName}
              </button>
            ),
          },
          {
            field: 'rollOrEmpId',
            label: 'Roll number',
            width: 'w-[17%]',
            cell: (row) => row.rollOrEmpId,
          },
          {
            label: 'Program',
            compactLabel: 'Prog.',
            width: 'w-[12%] md:max-lg:w-[10%]',
            cell: (row) => row.programCode,
          },
          {
            field: 'semesterNo',
            label: 'Semester',
            width: 'w-[14%] md:max-lg:w-[92px]',
            cell: (row) => row.semesterNo,
          },
          {
            label: 'Sections',
            compactLabel: 'Secs.',
            width: 'w-[10%] md:max-lg:w-[60px]',
            cell: enrolled,
          },
          { field: 'status', label: 'Status', width: 'w-32 lg:w-[15%]', cell: badge },
        ]}
        loading={isLoading || programs.isLoading}
        error={error ?? programs.error}
        retry={() => {
          void refetch();
          void programs.refetch();
        }}
        rows={data?.data ?? []}
        total={data?.meta.total ?? 0}
        name={(row) => row.fullName}
        open={(row) => {
          setId(row.id);
        }}
        summary={(row) => (
          <span className="grid gap-1 wrap-anywhere">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <strong>{row.fullName}</strong>
              {badge(row)}
            </span>
            <span>{row.rollOrEmpId}</span>
            <span className="text-xs text-muted">
              {row.programCode} · Semester {row.semesterNo} · {enrolled(row)} enrolled
            </span>
          </span>
        )}
      />
      {selected && !error && !programs.error && (
        <Dialog
          title="Student details"
          drawer
          close={() => {
            setId('');
          }}
        >
          <RecordPage
            title={selected.fullName}
            subtitle={selected.rollOrEmpId}
            status={badge(selected)}
            overview={
              <>
                <dl className="grid grid-cols-[1fr_auto] gap-4 rounded-lg bg-canvas p-4 text-sm">
                  <div>
                    <dt className="text-xs text-muted">Program</dt>
                    <dd className="mt-1 font-semibold">{selected.programCode}</dd>
                    <dd className="text-muted">
                      {choices.find((p) => p.id === selected.programId)?.name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Semester</dt>
                    <dd className="mt-1 font-semibold">{selected.semesterNo}</dd>
                  </div>
                </dl>
                <h3 className="mt-6 flex items-center gap-2 font-semibold">
                  <BookOpen size={17} className="text-action" />
                  Current registrations
                </h3>
                <p className="mt-1 text-sm text-muted">{term}</p>
                {selected.registrations.length ? (
                  <ul className="mt-3 divide-y divide-line border-t border-line">
                    {selected.registrations.map((r) => (
                      <li
                        key={r.courseCode}
                        className="flex flex-wrap items-center justify-between gap-2 py-4 text-sm"
                      >
                        <div>
                          <strong>
                            {r.courseCode} · {r.courseTitle}
                          </strong>
                          <p className="mt-1 text-muted">
                            Section {r.section} · {r.credits}{' '}
                            {r.credits === 1 ? 'credit' : 'credits'}
                          </p>
                        </div>
                        {r.status === 'ENROLLED' ? (
                          <StatusBadge tone="good">Enrolled</StatusBadge>
                        ) : (
                          <StatusBadge icon={CircleOff}>Withdrawn</StatusBadge>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 rounded-lg bg-canvas p-4 text-sm text-muted">
                    No registrations for this term.
                  </p>
                )}
              </>
            }
          />
        </Dialog>
      )}
    </>
  );
}
