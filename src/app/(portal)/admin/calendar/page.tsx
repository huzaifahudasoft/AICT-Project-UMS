import { CalendarPage } from '@/components/portal/calendar/page';

export const metadata = { title: 'Calendar' };

export default function Page({ searchParams }: PageProps<'/admin/calendar'>) {
  return <CalendarPage role="ADMIN" searchParams={searchParams} />;
}
