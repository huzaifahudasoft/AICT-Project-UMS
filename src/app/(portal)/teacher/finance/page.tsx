import { requirePage } from '@/lib/auth/pages';
export default async function Page() {
  await requirePage('/teacher/finance', 'TEACHER');
  return (
    <main id="main" className="p-8">
      <h1 className="heading">Access denied</h1>
      <p>Teachers do not have finance access.</p>
    </main>
  );
}
