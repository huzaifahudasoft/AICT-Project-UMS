import type { Actor } from '@/lib/auth';
import type { EffectiveGrantsDto } from './dto';

export interface StaffService {
  ownGrants(actor: Actor<'STAFF'>): Promise<EffectiveGrantsDto>;
}
