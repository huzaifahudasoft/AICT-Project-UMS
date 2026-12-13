import type { Actor } from '@/lib/auth';
import type { AttendanceEntryDto } from './dto';

export interface AttendanceService {
  ownHistory(actor: Actor<'STUDENT'>, enrollmentId: string): Promise<readonly AttendanceEntryDto[]>;
}
