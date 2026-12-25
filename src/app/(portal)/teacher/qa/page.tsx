import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/auth/pages';

export default async function Page() {
  await requirePage('/teacher', 'TEACHER');
  redirect('/teacher');
}
