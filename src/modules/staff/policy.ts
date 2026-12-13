// The single department must match the live Staff account. A missing record confers no grants.
export type OwnGrantsScope = Readonly<{
  staffId: string;
  departmentId: string;
}>;
