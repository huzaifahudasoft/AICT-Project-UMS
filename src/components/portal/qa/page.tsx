import { notFound } from 'next/navigation';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { models as db } from '@/lib/db/modelRegistry';
import { objectId } from '@/modules/auth/dto';
import { QaWorkspace } from './workspace';

export async function QaPage({ role, id }: { role: 'ADMIN' | 'TEACHER' | 'STUDENT'; id?: string }) {
  if (id && !objectId.safeParse(id).success) notFound();
  const actor = await requirePage(`/${role.toLowerCase()}/qa${id ? `/${id}` : ''}`, role);
  const offerings =
    role === 'ADMIN' ? await db.offerings.find({}, 'courseId termId section').lean() : [];
  const courses = role === 'ADMIN' ? await db.courses.find({}, 'code title').lean() : [];
  const terms = role === 'ADMIN' ? await db.terms.find({}, 'code').lean() : [];
  const choices = offerings.map((o) => ({
    id: String(o._id),
    termId: String(o.termId),
    label: `${courses.find((c) => c._id.equals(o.courseId))?.code ?? 'Course'} · ${o.section} · ${terms.find((t) => t._id.equals(o.termId))?.code ?? 'Term'}`,
  }));
  return (
    <PortalShell {...await portalData(actor)}>
      <QaWorkspace
        id={id}
        choices={choices}
        terms={terms.map((t) => ({ id: String(t._id), label: t.code }))}
      />
    </PortalShell>
  );
}
