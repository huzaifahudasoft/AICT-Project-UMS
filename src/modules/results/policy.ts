// Expose only current published snapshots, even while a plan is reopened.
export type OwnResultsScope = Readonly<{
  studentId: string;
  termId: string;
}>;
