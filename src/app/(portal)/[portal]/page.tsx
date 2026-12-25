import { redirect } from 'next/navigation';
import { Dashboard } from '@/components/portal/dashboard';
import { AccountCard } from './account-card';

export const metadata = { title: 'Overview' };

export default async function Overview({ searchParams, params }: PageProps<'/[portal]'>) {
  const query = await searchParams;
  if (
    (await params).portal === 'staff' &&
    (query.tool === 'notices.draft' || query.tool === 'cases.triage')
  )
    redirect('/staff');
  return query.view === 'profile' ? <AccountCard /> : <Dashboard />;
}
