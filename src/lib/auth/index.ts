export const roles = ['ADMIN', 'TEACHER', 'STUDENT', 'STAFF'] as const;
export type Role = (typeof roles)[number];

export const staffGrants = [
  'registry.read',
  'calendar.draft',
  'finance.draft',
  'finance.post',
  'cases.triage',
  'notices.draft',
] as const;
export type StaffGrant = (typeof staffGrants)[number];

// Server-derived identity only. A role narrows a type; it does not authorize a resource.
export type Actor<R extends Role = Role> = Readonly<{ userId: string; role: R }>;
