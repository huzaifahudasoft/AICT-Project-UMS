import { roles, type Role } from '@/lib/auth';
import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  code,
  flag,
  integer,
  namedIndex,
  oneOf,
  optionalRef,
  text,
} from '@/lib/db/baseSchema';

function studentRequired(this: { role: Role }) {
  return this.role === 'STUDENT';
}

export const userSchema = baseSchema('users', {
  fullName: text,
  email: { ...text, lowercase: true },
  rollOrEmpId: code,
  passwordHash: { type: String, required: true, select: false },
  role: { ...oneOf(roles), immutable: true },
  departmentId: optionalRef('departments'),
  programId: { ...optionalRef('programs'), required: studentRequired },
  semesterNo: { ...integer(), required: studentRequired },
  phone: { type: String, trim: true },
  address: { type: String, trim: true },
  status: oneOf(['ACTIVE', 'SUSPENDED', 'ARCHIVED']),
  mustChangePassword: flag,
  theme: oneOf(['SYSTEM', 'LIGHT', 'DARK']),
  authVersion: integer(),
});
namedIndex(userSchema, { email: 1 }, { unique: true });
namedIndex(userSchema, { rollOrEmpId: 1 }, { unique: true });
namedIndex(userSchema, { departmentId: 1, role: 1, status: 1 });

export type ProfileProjection = Readonly<{
  _id: DocumentId;
  fullName: string;
  role: Role;
}>;
