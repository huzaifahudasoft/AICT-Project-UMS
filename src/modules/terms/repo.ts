import type { StudentWindowScope } from './policy';
import type { WindowProjection } from './schema';

export interface TermRepository {
  ownWindow(scope: StudentWindowScope): Promise<WindowProjection | null>;
}
