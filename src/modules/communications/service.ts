import type { Actor } from '@/lib/auth';
import type { InboxItemDto } from './dto';

export interface CommunicationService {
  ownInbox(actor: Actor): Promise<readonly InboxItemDto[]>;
}
