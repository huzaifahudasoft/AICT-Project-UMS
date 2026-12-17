import { LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { PortalShell } from '@/components/portal/shell';
import { EmptyState } from '@/components/ui/feedback';
import type { Role } from '@/lib/auth';
import { portalData, requirePage } from '@/lib/auth/pages';
import { models as db } from '@/lib/db/modelRegistry';
import { AuditView } from './audit';
import { ReportsView } from './reports';
export async function ReportsPage({ role, audit = false }: { role: Role; audit?: boolean }) {
  const home = `/${role.toLowerCase()}`;
  const actor = await requirePage(`${home}/${audit ? 'audit' : 'reports'}`, role);
  const allowed = audit
    ? role === 'ADMIN'
    : role === 'ADMIN' ||
      role === 'TEACHER' ||
      (role === 'STAFF' &&
        !!actor.user.departmentId &&
        ['registry.read', 'cases.triage', 'finance.draft', 'finance.post'].some((g) =>
          actor.capabilities.includes(g),
        ));
  if (!allowed)
    return (
      <main id="main" className="mx-auto grid min-h-dvh max-w-lg items-center p-4">
        <div role="alert" className="panel">
          <EmptyState
            icon={LockKeyhole}
            title="Access denied"
            action={
              <Link className="secondary" href={home}>
                Return to overview
              </Link>
            }
          >
            Your account cannot access this workspace.
          </EmptyState>
        </div>
      </main>
    );
  const offerings = !audit
    ? await db.offerings
        .find(
          role === 'TEACHER'
            ? { teacherId: actor.user._id }
            : role === 'STAFF'
              ? { departmentId: String(actor.user.departmentId) }
              : {},
          'courseId termId departmentId section',
        )
        .lean()
    : [];
  const courses = !audit
    ? await db.courses.find({ _id: { $in: offerings.map((o) => o.courseId) } }, 'code').lean()
    : [];
  const terms = !audit ? await db.terms.find({}, 'code').lean() : [];
  const departments =
    role === 'ADMIN' && !audit ? await db.departments.find({}, 'name code').lean() : [];
  const choices = {
    offerings: offerings.map((o) => ({
      id: String(o._id),
      termId: String(o.termId),
      departmentId: String(o.departmentId),
      label: `${courses.find((c) => c._id.equals(o.courseId))?.code ?? 'Course'} · ${o.section} · ${terms.find((t) => t._id.equals(o.termId))?.code ?? 'Term'}`,
    })),
    terms: terms.map((t) => ({ id: String(t._id), label: t.code })),
    departments: departments.map((d) => ({ id: String(d._id), label: `${d.code} · ${d.name}` })),
  };
  return (
    <PortalShell {...await portalData(actor)}>
      {audit ? <AuditView /> : <ReportsView choices={choices} />}
    </PortalShell>
  );
}
