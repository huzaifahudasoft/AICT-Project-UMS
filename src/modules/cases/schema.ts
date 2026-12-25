import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  code,
  embedded,
  namedIndex,
  oneOf,
  optionalRef,
  protectHistory,
  ref,
  text,
} from '@/lib/db/baseSchema';

export const caseSchema = baseSchema('cases', {
  caseNo: code,
  studentId: ref('users'),
  departmentId: ref('departments'),
  type: oneOf(['WITHDRAWAL', 'INFO_CORRECTION', 'GENERAL', 'COMPLAINT']),
  category: String,
  subject: text,
  details: text,
  enrollmentId: optionalRef('enrollments'),
  changes: embedded({ fullName: String, phone: String, address: String }),
  assigneeId: optionalRef('users'),
  status: oneOf(['PENDING', 'REVIEW', 'FORWARDED', 'NEEDS_INFO', 'APPROVED', 'REJECTED']),
  decisionBy: optionalRef('users'),
  decidedAt: Date,
});
namedIndex(caseSchema, { caseNo: 1 }, { unique: true });
namedIndex(caseSchema, { assigneeId: 1, status: 1 });
namedIndex(caseSchema, { studentId: 1, createdAt: -1 });

export const caseEventSchema = baseSchema('caseEvents', {
  caseId: ref('cases'),
  actorId: ref('users'),
  stage: text,
  visibility: oneOf(['PUBLIC', 'INTERNAL']),
  text,
});
namedIndex(caseEventSchema, { caseId: 1, createdAt: 1 });
protectHistory(caseEventSchema, 'append-only');

export type PublicEventProjection = Readonly<{
  caseId: DocumentId;
  stage: string;
  text: string;
  createdAt: Date;
}>;
