import type { Actor } from '@/lib/auth';
import type { WeeklyClassDto } from './dto';

export interface CalendarService {
  ownWeeklyClasses(actor: Actor<'STUDENT'>, termId: string): Promise<readonly WeeklyClassDto[]>;
}
