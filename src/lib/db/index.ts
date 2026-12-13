import type { Types } from 'mongoose';

export type DocumentId = Types.ObjectId;
export type StoredDecimal = Types.Decimal128;

// SDD pp. 3–6. Use these exact names when binding models and building the migration registry.
export const collectionsByOwner = {
  auth: ['sessions'],
  users: ['users', 'settings'],
  staff: ['staffGrants'],
  catalog: ['departments', 'programs', 'rooms', 'courses', 'offerings'],
  terms: ['policies', 'terms', 'windows'],
  calendar: ['slots'],
  enrollment: ['enrollments'],
  attendance: ['meetings', 'attendance'],
  assessments: ['plans', 'marks'],
  results: ['results'],
  finance: ['feeTemplates', 'invoices', 'receipts'],
  cases: ['cases', 'caseEvents'],
  qa: ['qaForms', 'qaParticipation', 'qaAnswers'],
  communications: ['announcements', 'notifications'],
  reports: [],
  audit: ['audit'],
  workers: ['outbox'],
  http: ['idempotency'],
  db: ['counters', 'locks', 'migrations'],
} as const;

export type CollectionName = (typeof collectionsByOwner)[keyof typeof collectionsByOwner][number];
