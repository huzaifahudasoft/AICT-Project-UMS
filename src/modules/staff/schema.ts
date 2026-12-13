import type { StaffGrant } from '@/lib/auth';
import type { DocumentId } from '@/lib/db';

export type GrantsProjection = Readonly<{
  staffId: DocumentId;
  departmentId: DocumentId;
  grants: readonly StaffGrant[];
}>;
