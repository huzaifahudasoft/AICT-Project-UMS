import { CalendarPage } from '@/components/portal/calendar/page';

export const metadata = { title: 'Calendar' };

export default function Page({ searchParams }: PageProps<'/teacher/calendar'>) {
  return <CalendarPage role="TEACHER" searchParams={searchParams} />;
}
