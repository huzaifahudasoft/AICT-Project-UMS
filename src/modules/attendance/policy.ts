// Verify ownership and the enrollment interval at each saved meeting start.
export type OwnAttendanceScope = Readonly<{
  studentId: string;
  enrollmentId: string;
}>;
