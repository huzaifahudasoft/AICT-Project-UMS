// Only published weekly slots for enrolled offerings belong on this calendar.
export type StudentCalendarScope = Readonly<{
  studentId: string;
  termId: string;
}>;
