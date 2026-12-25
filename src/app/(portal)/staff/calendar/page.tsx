import { CalendarPage } from '@/components/portal/calendar/page';

export const metadata = { title: 'Calendar' };

export default function Page({ searchParams }: PageProps<'/staff/calendar'>) {
  return <CalendarPage role="STAFF" searchParams={searchParams} />;
}
