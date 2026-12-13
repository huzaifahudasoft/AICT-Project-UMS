import type { DocumentId } from '@/lib/db';

export type CourseProjection = Readonly<{
  _id: DocumentId;
  code: string;
  title: string;
  creditHours: number;
}>;
