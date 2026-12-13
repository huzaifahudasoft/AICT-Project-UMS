export type AttendanceEntryDto = Readonly<{
  meetingId: string;
  date: string;
  status: 'PRESENT' | 'ABSENT';
}>;
