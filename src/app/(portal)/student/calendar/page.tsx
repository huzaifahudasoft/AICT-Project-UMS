import { CalendarPage } from '@/components/portal/calendar/page';

export const metadata = { title: 'Timetable' };

export default function Page({ searchParams }: PageProps<'/student/calendar'>) {
  return <CalendarPage role="STUDENT" searchParams={searchParams} />;
}
