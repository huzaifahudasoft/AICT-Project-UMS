import type { Role } from '@/lib/auth';
import type { DocumentId } from '@/lib/db';

export type ProfileProjection = Readonly<{
  _id: DocumentId;
  fullName: string;
  role: Role;
}>;
