import type { DocumentId } from '@/lib/db';
import { baseSchema, instant, namedIndex, oneOf, ref } from '@/lib/db/baseSchema';

export const enrollmentSchema = baseSchema('enrollments', {
  studentId: ref('users'),
  offeringId: ref('offerings'),
  termId: ref('terms'),
  courseId: ref('courses'),
  enrolledAt: instant,
  withdrawnAt: Date,
  status: oneOf(['ENROLLED', 'WITHDRAWN']),
});
namedIndex(enrollmentSchema, { studentId: 1, termId: 1, courseId: 1 }, { unique: true });
namedIndex(enrollmentSchema, { offeringId: 1, status: 1 });
namedIndex(enrollmentSchema, { studentId: 1, termId: 1 });

export type EnrollmentProjection = Readonly<{
  _id: DocumentId;
  offeringId: DocumentId;
  enrolledAt: Date;
  withdrawnAt?: Date;
}>;
