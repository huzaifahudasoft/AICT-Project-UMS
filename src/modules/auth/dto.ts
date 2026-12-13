import type { Role } from '@/lib/auth';

export type ViewerDto = Readonly<{
  id: string;
  fullName: string;
  role: Role;
  theme: 'SYSTEM' | 'LIGHT' | 'DARK';
  mustChangePassword: boolean;
}>;
