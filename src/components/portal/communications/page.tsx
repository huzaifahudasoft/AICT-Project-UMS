import { PortalShell } from '@/components/portal/shell';
import type { Role } from '@/lib/auth';
import { portalData, requirePage } from '@/lib/auth/pages';
import { models as db } from '@/lib/db/modelRegistry';
import { Announcements } from './announcements';
import { Notifications } from './notifications';
export async function CommunicationsPage({
  role,
  kind,
}: {
  role: Role;
  kind: 'announcements' | 'notifications';
}) {
  const actor = await requirePage(`/${role.toLowerCase()}/${kind}`, role);
  const author = role === 'ADMIN' || role === 'TEACHER';
  const offerings = author
    ? await db.offerings
        .find(role === 'TEACHER' ? { teacherId: actor.user._id } : {}, 'courseId termId section')
        .lean()
    : [];
  const courses = author ? await db.courses.find({}, 'code title').lean() : [];
  const terms = author ? await db.terms.find({}, 'code').lean() : [];
  const departments = role === 'ADMIN' ? await db.departments.find({}, 'code name').lean() : [];
  const programs = role === 'ADMIN' ? await db.programs.find({}, 'code name').lean() : [];
  const choices = {
    OFFERING: offerings.map((o) => ({
      id: String(o._id),
      label: `${courses.find((c) => c._id.equals(o.courseId))?.code ?? 'Course'} · ${o.section} · ${terms.find((t) => t._id.equals(o.termId))?.code ?? 'Term'}`,
    })),
    DEPARTMENT: departments.map((d) => ({ id: String(d._id), label: `${d.code} · ${d.name}` })),
    PROGRAM: programs.map((p) => ({ id: String(p._id), label: `${p.code} · ${p.name}` })),
  };
  return (
    <PortalShell {...await portalData(actor)}>
      {kind === 'announcements' ? <Announcements choices={choices} /> : <Notifications />}
    </PortalShell>
  );
}
