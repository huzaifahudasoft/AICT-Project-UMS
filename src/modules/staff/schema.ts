import { staffGrants, type StaffGrant } from '@/lib/auth';
import type { DocumentId } from '@/lib/db';
import { baseSchema, namedIndex, oneOf, ref, text } from '@/lib/db/baseSchema';

export const staffGrantSchema = baseSchema('staffGrants', {
  staffId: ref('users'),
  departmentId: ref('departments'),
  grants: {
    type: [oneOf(staffGrants)],
    required: true,
    default: undefined,
    castNonArrays: false,
    validate: (values: StaffGrant[]) => new Set(values).size === values.length,
  },
  grantedBy: ref('users'),
  reason: text,
});
namedIndex(staffGrantSchema, { staffId: 1 }, { unique: true });

export type GrantsProjection = Readonly<{
  staffId: DocumentId;
  departmentId: DocumentId;
  grants: readonly StaffGrant[];
}>;
