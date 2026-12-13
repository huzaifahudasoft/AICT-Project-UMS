import type { Actor } from '@/lib/auth';
import type { EnrollmentDto } from './dto';

export interface EnrollmentService {
  ownEnrollments(actor: Actor<'STUDENT'>, termId: string): Promise<readonly EnrollmentDto[]>;
}
