import type { Actor } from '@/lib/auth';
import type { WindowDto } from './dto';

export interface TermService {
  ownWindow(actor: Actor<'STUDENT'>, termId: string): Promise<WindowDto | null>;
}
