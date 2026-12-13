export type EnrollmentDto = Readonly<{
  id: string;
  offeringId: string;
  enrolledAt: string;
  withdrawnAt?: string;
}>;
