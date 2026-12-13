// Filter to public events in the query. Never fetch private notes into this projection.
export type OwnCaseScope = Readonly<{
  studentId: string;
  caseId: string;
}>;
