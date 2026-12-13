import type { OwnAttendanceScope } from './policy';
import type { AttendanceProjection } from './schema';

export interface AttendanceRepository {
  ownHistory(scope: OwnAttendanceScope): Promise<readonly AttendanceProjection[]>;
}
