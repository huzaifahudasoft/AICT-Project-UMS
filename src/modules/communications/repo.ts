import type { OwnInboxScope } from './policy';
import type { InboxProjection } from './schema';

export interface CommunicationRepository {
  ownInbox(scope: OwnInboxScope): Promise<readonly InboxProjection[]>;
}
