import type { StudentCalendarScope } from './policy';
import type { WeeklyClassProjection } from './schema';

export interface CalendarRepository {
  ownWeeklyClasses(scope: StudentCalendarScope): Promise<readonly WeeklyClassProjection[]>;
}
