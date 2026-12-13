import type { Actor } from '@/lib/auth';
import type { RegistrationCountDto } from './dto';

export interface ReportService {
  assignedRegistrationCounts(
    actor: Actor<'TEACHER'>,
    termId: string,
  ): Promise<readonly RegistrationCountDto[]>;
}
