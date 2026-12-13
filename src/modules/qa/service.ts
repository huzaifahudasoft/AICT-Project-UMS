import type { Actor } from '@/lib/auth';
import type { QaSummaryDto } from './dto';

export interface QaService {
  closedFormSummary(actor: Actor<'ADMIN' | 'TEACHER'>, formId: string): Promise<QaSummaryDto>;
}
