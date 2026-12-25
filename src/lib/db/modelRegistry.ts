import { markSchema, planSchema } from '@/modules/assessments/schema';
import { attendanceSchema, meetingSchema } from '@/modules/attendance/schema';
import { auditSchema } from '@/modules/audit/schema';
import { sessionSchema } from '@/modules/auth/schema';
import { slotSchema } from '@/modules/calendar/schema';
import { caseEventSchema, caseSchema } from '@/modules/cases/schema';
import {
  courseSchema,
  departmentSchema,
  policySchema,
  programSchema,
  roomSchema,
  settingSchema,
} from '@/modules/catalog/schema';
import {
  announcementSchema,
  notificationSchema,
  outboxSchema,
} from '@/modules/communications/schema';
import { enrollmentSchema } from '@/modules/enrollment/schema';
import { feeTemplateSchema, invoiceSchema, receiptSchema } from '@/modules/finance/schema';
import { qaAnswerSchema, qaFormSchema, qaParticipationSchema } from '@/modules/qa/schema';
import { resultSchema } from '@/modules/results/schema';
import { staffGrantSchema } from '@/modules/staff/schema';
import { offeringSchema, termSchema, windowSchema } from '@/modules/terms/schema';
import { userSchema } from '@/modules/users/schema';
import { getOrCreateModel } from './baseSchema';
import type { CollectionName } from './index';
import { counterSchema, idempotencySchema, lockSchema, migrationSchema } from './platformSchemas';

export const models = {
  users: getOrCreateModel(userSchema),
  staffGrants: getOrCreateModel(staffGrantSchema),
  sessions: getOrCreateModel(sessionSchema),
  departments: getOrCreateModel(departmentSchema),
  programs: getOrCreateModel(programSchema),
  rooms: getOrCreateModel(roomSchema),
  courses: getOrCreateModel(courseSchema),
  settings: getOrCreateModel(settingSchema),
  policies: getOrCreateModel(policySchema),
  terms: getOrCreateModel(termSchema),
  offerings: getOrCreateModel(offeringSchema),
  windows: getOrCreateModel(windowSchema),
  enrollments: getOrCreateModel(enrollmentSchema),
  slots: getOrCreateModel(slotSchema),
  meetings: getOrCreateModel(meetingSchema),
  attendance: getOrCreateModel(attendanceSchema),
  plans: getOrCreateModel(planSchema),
  marks: getOrCreateModel(markSchema),
  results: getOrCreateModel(resultSchema),
  feeTemplates: getOrCreateModel(feeTemplateSchema),
  invoices: getOrCreateModel(invoiceSchema),
  receipts: getOrCreateModel(receiptSchema),
  cases: getOrCreateModel(caseSchema),
  caseEvents: getOrCreateModel(caseEventSchema),
  qaForms: getOrCreateModel(qaFormSchema),
  qaParticipation: getOrCreateModel(qaParticipationSchema),
  qaAnswers: getOrCreateModel(qaAnswerSchema),
  announcements: getOrCreateModel(announcementSchema),
  notifications: getOrCreateModel(notificationSchema),
  outbox: getOrCreateModel(outboxSchema),
  audit: getOrCreateModel(auditSchema),
  idempotency: getOrCreateModel(idempotencySchema),
  counters: getOrCreateModel(counterSchema),
  locks: getOrCreateModel(lockSchema),
  migrations: getOrCreateModel(migrationSchema),
} satisfies Record<CollectionName, unknown>;

export const collectionNames = Object.keys(models) as CollectionName[];

export const modelRegistry = collectionNames.map((collectionName) => {
  const model = models[collectionName];
  if (model.collection.name !== collectionName)
    throw new Error(`Incorrect binding: ${collectionName}`);
  const expectedIndexNames = model.schema.indexes().map(([, options]) => {
    if (!options.name) throw new Error(`Unnamed index: ${collectionName}`);
    return options.name;
  });
  return { collectionName, model, expectedIndexNames } as const;
});

// Kept outside the legacy registry so migration 001 and its validators stay unchanged.
export const avatarCollectionName = 'avatars';
export const datesheetCollectionName = 'datesheets';
