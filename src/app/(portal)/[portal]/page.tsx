import { Dashboard } from '@/components/portal/dashboard';
import { AccountCard } from './account-card';

export const metadata = { title: 'Overview' };

export default async function Overview({ searchParams }: PageProps<'/[portal]'>) {
  return (await searchParams).view === 'profile' ? <AccountCard /> : <Dashboard />;
}
