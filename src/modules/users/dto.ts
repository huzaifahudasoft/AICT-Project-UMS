import type { Role } from '@/lib/auth';

export type ProfileDto = Readonly<{
  id: string;
  fullName: string;
  role: Role;
}>;
