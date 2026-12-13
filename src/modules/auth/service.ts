import type { SessionLookup } from './policy';
import type { ViewerDto } from './dto';

export interface AuthService {
  resolveViewer(lookup: SessionLookup): Promise<ViewerDto | null>;
}
