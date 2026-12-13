import type { Actor } from '@/lib/auth';
import type { PublicEventDto } from './dto';

export interface CaseService {
  ownPublicTimeline(actor: Actor<'STUDENT'>, caseId: string): Promise<readonly PublicEventDto[]>;
}
