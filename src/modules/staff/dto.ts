import type { StaffGrant } from '@/lib/auth';

export type EffectiveGrantsDto = Readonly<{
  grants: readonly StaffGrant[];
}>;
