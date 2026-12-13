import type { Actor } from '@/lib/auth';
import type { PublishedResultDto } from './dto';

export interface ResultService {
  ownPublishedResults(
    actor: Actor<'STUDENT'>,
    termId: string,
  ): Promise<readonly PublishedResultDto[]>;
}
