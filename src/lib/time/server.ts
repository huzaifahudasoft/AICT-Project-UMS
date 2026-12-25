import 'server-only';
import { resolveTimeZone } from '@/lib/config/timezone';
import { campusToUtc as toUtc, utcToCampus as toCampus } from './index';

export { expandWeeklySlots, isoWeekday, parseCampusDate } from './index';
export function utcToCampus(instant: Date | string, timeZone = resolveTimeZone(process.env)) {
  return toCampus(instant, timeZone);
}
export function campusToUtc(
  date: string,
  minutes: number,
  timeZone = resolveTimeZone(process.env),
) {
  return toUtc(date, minutes, timeZone);
}
