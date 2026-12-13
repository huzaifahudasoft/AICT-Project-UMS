// Aggregate only assigned offerings. Reports have no collection of their own.
export type AssignedReportScope = Readonly<{
  teacherId: string;
  termId: string;
}>;
