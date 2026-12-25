'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Building2,
  CalendarDays,
  DoorOpen,
  GraduationCap,
  Layers,
  Plus,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useAccount } from '@/components/portal/shell';
import { ListPage, type Column } from '@/components/ui/list-page';
import { api } from '@/lib/auth/client';
import {
  adminRecord,
  catalogQuery,
  department,
  initialSearch,
  resources,
  type CatalogRow,
  type CatalogSearch,
  type Resource,
} from '@/modules/catalog/dto';
import { pageOf, Saved, useOptions } from '../catalog-ui';
import { CatalogDialog, Status } from './catalog-dialog';

const sections = {
  departments: {
    title: 'Departments',
    Icon: Building2,
    description: 'Manage the departments that own programs and courses.',
  },
  programs: {
    title: 'Programs',
    Icon: GraduationCap,
    description: 'Set the department and semester count for each degree program.',
  },
  rooms: {
    title: 'Rooms',
    Icon: DoorOpen,
    description: 'Find teaching spaces by building and seating capacity.',
  },
  courses: {
    title: 'Courses',
    Icon: BookOpen,
    description: 'Manage course definitions and check dependencies before archiving.',
  },
  terms: { title: 'Terms & Windows', Icon: CalendarDays },
  offerings: { title: 'Offerings', Icon: Layers },
};
const list = pageOf(adminRecord);
export function Sections({ current }: { current: keyof typeof sections }) {
  return (
    <nav
      aria-label="Academic catalog"
      className="grid grid-cols-2 gap-x-2 border-b border-line px-3 pt-1 md:grid-cols-3 lg:flex lg:gap-4 lg:px-4 lg:pt-2 wide:gap-6"
    >
      {([...resources, 'terms', 'offerings'] as const).map((key) => {
        const { title, Icon } = sections[key];
        return (
          <Link
            key={key}
            href={key === 'departments' ? '/admin/academics' : `/admin/academics?tab=${key}`}
            aria-current={key === current ? 'page' : undefined}
            className="flex min-h-12 items-center justify-center gap-1.5 border-b-2 border-transparent text-center text-sm font-medium text-muted max-sm:text-[13px] hover:text-ink aria-[current=page]:border-action aria-[current=page]:font-semibold aria-[current=page]:text-action md:px-1"
          >
            <Icon size={17} className="shrink-0 max-[350px]:hidden" />
            {title}
          </Link>
        );
      })}
    </nav>
  );
}
const quantity = (n: number, unit: string) => `${String(n)} ${unit}${n === 1 ? '' : 's'}`;
const label = (row: CatalogRow) =>
  'title' in row ? row.title : 'building' in row ? row.building : row.name;

export function Academics({ resource, initial }: { resource: Resource; initial: CatalogSearch }) {
  const { auth, user } = useAccount();
  const cache = useQueryClient();
  const router = useRouter();
  const [filters, setFilters] = useState(initial);
  const [target, setTarget] = useState<CatalogRow | 'new' | null>(null);
  const [notice, setNotice] = useState('');
  const { title, description } = sections[resource];
  const singular = resource.slice(0, -1);
  const scoped = resource === 'courses' || resource === 'programs';
  const { departmentId, status, building, minCapacity } = filters;
  const deps = useOptions('departments', department, scoped);
  const departments = deps.data ?? [];
  const query = useQuery({
    queryKey: ['catalog', user.id, user.role, resource, filters],
    queryFn: ({ signal }) => api(`${resource}${catalogQuery(filters)}`, list, { auth, signal }),
  });
  const update = useCallback((change: Partial<CatalogSearch>) => {
    setFilters((prev) => ({ ...prev, page: 1, ...change }));
  }, []);
  useEffect(() => {
    window.history.replaceState(null, '', `/admin/academics${catalogQuery(filters, resource)}`);
  }, [resource, filters]);
  function refresh() {
    void cache.invalidateQueries({ queryKey: ['catalog'] });
  }
  function saved(message: string) {
    setTarget(null);
    setNotice(message);
    refresh();
    if (resource === 'departments' || resource === 'programs') router.refresh();
    void cache.invalidateQueries({ queryKey: ['dashboard'] });
  }
  const departmentFor = (id: string) => departments.find((d) => d.id === id);
  const columns: Column<CatalogRow>[] = [
    {
      field: 'code',
      label: 'Code',
      width: resource === 'courses' ? 'w-[14%]' : 'w-1/5',
      cell: (row) => <span className="font-semibold">{row.code}</span>,
    },
    {
      field: resource === 'courses' ? 'title' : resource === 'rooms' ? 'building' : 'name',
      label: resource === 'courses' ? 'Title' : resource === 'rooms' ? 'Building' : 'Name',
      cell: label,
    },
  ];
  if (scoped)
    columns.push({
      label: 'Department',
      compactLabel: 'Dept.',
      width: 'w-[21%] md:max-lg:w-[11%]',
      cell: (row) => {
        const dept = 'departmentId' in row && departmentFor(row.departmentId);
        return dept ? (
          <span className="text-muted" title={dept.name}>
            <span className="md:max-lg:hidden">{dept.name}</span>
            <span className="hidden md:max-lg:inline">{dept.code}</span>
          </span>
        ) : (
          '—'
        );
      },
    });
  if (resource === 'programs')
    columns.push({
      field: 'totalSemesters',
      label: 'Semesters',
      width: 'w-[18%]',
      cell: (row) => 'totalSemesters' in row && row.totalSemesters,
    });
  if (resource === 'rooms')
    columns.push({
      field: 'capacity',
      label: 'Capacity',
      width: 'w-1/5',
      cell: (row) => 'capacity' in row && quantity(row.capacity, 'seat'),
    });
  if (resource === 'courses')
    columns.push(
      {
        field: 'creditHours',
        label: 'Credits',
        width: 'w-[12%]',
        cell: (row) => 'creditHours' in row && row.creditHours,
      },
      {
        label: 'Offerings',
        width: 'w-[13%]',
        cell: (row) => 'dependentCounts' in row && row.dependentCounts.offerings,
      },
    );
  columns.push({
    label: 'Status',
    width: 'w-[17%]',
    ...(resource !== 'rooms' && { field: 'status' }),
    cell: (row) => <Status status={row.status} />,
  });
  const chips = [];
  if (departmentId)
    chips.push({
      label: departmentFor(departmentId)?.name ?? 'Department',
      remove: () => {
        update({ departmentId: undefined });
      },
    });
  if (status)
    chips.push({
      label: status === 'ACTIVE' ? 'Active' : 'Archived',
      remove: () => {
        update({ status: undefined });
      },
    });
  if (building)
    chips.push({
      label: building,
      remove: () => {
        update({ building: undefined });
      },
    });
  if (minCapacity)
    chips.push({
      label: `At least ${String(minCapacity)} seats`,
      remove: () => {
        update({ minCapacity: undefined });
      },
    });
  return (
    <>
      <Saved
        message={notice}
        dismiss={() => {
          setNotice('');
        }}
      />
      <ListPage
        title={title}
        heading="Academics"
        singular={singular}
        description={description}
        breadcrumbs={[{ label: 'Admin portal', href: '/admin' }]}
        sections={<Sections current={resource} />}
        primary={
          <button
            type="button"
            className="primary"
            disabled={deps.isLoading || !!deps.error}
            onClick={() => {
              setTarget('new');
            }}
          >
            <Plus size={18} />
            <span>
              Create <span className="max-md:sr-only">{singular}</span>
            </span>
          </button>
        }
        query={filters}
        update={update}
        clear={() => {
          setFilters(initialSearch);
        }}
        chips={chips}
        placeholder={`Search ${resource}`}
        filterCount={resource === 'departments' ? 1 : 2}
        filters={
          resource === 'rooms' ? (
            <>
              <input
                className="control"
                aria-label="Filter by building"
                placeholder="Building"
                type="search"
                maxLength={120}
                value={building ?? ''}
                onChange={(e) => {
                  update({ building: e.target.value || undefined });
                }}
              />
              <input
                className="control"
                aria-label="Minimum capacity"
                placeholder="Minimum seats"
                type="number"
                min={1}
                value={minCapacity ?? ''}
                onChange={(e) => {
                  const value = e.target.valueAsNumber;
                  update({
                    minCapacity: Number.isSafeInteger(value) && value > 0 ? value : undefined,
                  });
                }}
              />
            </>
          ) : (
            <>
              {scoped && (
                <select
                  className="control"
                  aria-label="Filter by department"
                  value={departmentId ?? ''}
                  onChange={(e) => {
                    update({ departmentId: e.target.value || undefined });
                  }}
                >
                  <option value="">All departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
              <select
                className="control"
                aria-label="Filter by status"
                value={status ?? ''}
                onChange={(e) => {
                  update({
                    status: department.shape.status.options.find((s) => s === e.target.value),
                  });
                }}
              >
                <option value="">All statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </>
          )
        }
        loading={query.isLoading || deps.isLoading}
        error={query.error ?? deps.error}
        retry={refresh}
        rows={query.data?.data ?? []}
        total={query.data?.meta.total ?? 0}
        name={(row) => row.code}
        columns={columns}
        open={setTarget}
        summary={(row) => (
          <span className="grid gap-1 wrap-anywhere">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <strong>{row.code}</strong>
              <Status status={row.status} />
            </span>
            {label(row)}
            <span className="text-xs text-muted">
              {'departmentId' in row && `${departmentFor(row.departmentId)?.name ?? '—'} · `}
              {'creditHours' in row &&
                `${quantity(row.creditHours, 'credit')} · ${quantity(row.dependentCounts.offerings, 'offering')}`}
              {'capacity' in row && quantity(row.capacity, 'seat')}
              {'totalSemesters' in row && quantity(row.totalSemesters, 'semester')}
            </span>
          </span>
        )}
      />
      {target && (
        <CatalogDialog
          resource={resource}
          target={target}
          departments={departments}
          departmentId={departmentId ?? ''}
          close={() => {
            setTarget(null);
          }}
          saved={saved}
          refresh={refresh}
        />
      )}
    </>
  );
}
