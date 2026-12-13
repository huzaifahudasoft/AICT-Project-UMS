import type { Actor } from '@/lib/auth';
import type { ProfileDto } from './dto';

export interface UserService {
  ownProfile(actor: Actor): Promise<ProfileDto>;
}
