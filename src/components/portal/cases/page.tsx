import { notFound } from 'next/navigation';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { models as db } from '@/lib/db/modelRegistry';
import { objectId } from '@/modules/auth/dto';
import { CasesWorkspace } from './workspace';
export async function CasesPage({
  role,
  id,
}: {
  role: 'ADMIN' | 'STAFF' | 'STUDENT';
  id?: string;
}) {
  if (id && !objectId.safeParse(id).success) notFound();
  const actor = await requirePage(`/${role.toLowerCase()}/cases${id ? `/${id}` : ''}`, role);
  if (role === 'STAFF' && !actor.capabilities.includes('cases.triage'))
    return (
      <main id="main" className="p-8">
        <h1 className="heading">Access denied</h1>
        <p>Case triage access requires an authorized Staff grant.</p>
      </main>
    );
  const grants =
    role === 'STUDENT'
      ? []
      : await db.staffGrants
          .find({
            grants: 'cases.triage',
            ...(role === 'STAFF' && { departmentId: actor.staff?.departmentId ?? '' }),
          })
          .lean();
  const staff = grants.length
    ? await db.users
        .find(
          { _id: { $in: grants.map((g) => g.staffId) }, role: 'STAFF', status: 'ACTIVE' },
          'fullName departmentId',
        )
        .lean()
    : [];
  const assignees = staff.flatMap((s) =>
    grants.some((g) => g.staffId.equals(s._id) && g.departmentId.equals(s.departmentId))
      ? [{ id: String(s._id), departmentId: String(s.departmentId), name: s.fullName }]
      : [],
  );
  const departments =
    role === 'ADMIN'
      ? (await db.departments.find({}, 'name').sort({ name: 1 }).lean()).map((d) => ({
          id: String(d._id),
          name: d.name,
        }))
      : [];
  return (
    <PortalShell {...await portalData(actor)}>
      <CasesWorkspace id={id} assignees={assignees} departments={departments} />
    </PortalShell>
  );
}
