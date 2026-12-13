// A Teacher role alone is insufficient. Verify the current offering assignment.
export type AssignedPlanScope = Readonly<{
  teacherId: string;
  offeringId: string;
}>;
