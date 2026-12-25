import { notFound } from 'next/navigation';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { models as db } from '@/lib/db/modelRegistry';
import { objectId } from '@/modules/auth/dto';
import { FinanceWorkspace } from './workspace';
export async function FinancePage({ role, id }: { role: 'ADMIN' | 'STAFF'; id?: string }) {
  if (id && !objectId.safeParse(id).success) notFound();
  const path = `/${role.toLowerCase()}/finance${id ? `/invoices/${id}` : ''}`;
  const actor = await requirePage(path, role);
  if (
    role === 'STAFF' &&
    !actor.capabilities.some((c) => c === 'finance.draft' || c === 'finance.post')
  )
    return (
      <main id="main" className="p-8">
        <h1 className="heading">Access denied</h1>
        <p>Finance access requires an authorized Staff grant.</p>
      </main>
    );
  const canDraft = role === 'ADMIN' || actor.capabilities.includes('finance.draft');
  const rows = canDraft
    ? await db.users
        .find(
          {
            role: 'STUDENT',
            status: 'ACTIVE',
            ...(role === 'STAFF' && { departmentId: actor.staff?.departmentId ?? '' }),
          },
          'fullName rollOrEmpId',
        )
        .sort({ fullName: 1 })
        .lean()
    : [];
  const students = rows.map((r) => ({
    id: String(r._id),
    label: `${r.rollOrEmpId} · ${r.fullName}`,
  }));
  return (
    <PortalShell {...await portalData(actor)}>
      <FinanceWorkspace id={id} students={students} />
    </PortalShell>
  );
}
