import { Temporal } from '@js-temporal/polyfill';

export const campusTimeZone = 'Asia/Karachi';

export function parseCampusDate(date: string): Temporal.PlainDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError('Expected YYYY-MM-DD');
  return Temporal.PlainDate.from(date);
}

function assertMinute(minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1439) {
    throw new RangeError('Local minutes must be between 0 and 1439');
  }
}

export function utcToCampus(instant: Date | string, timeZone = campusTimeZone) {
  const utc =
    typeof instant === 'string'
      ? Temporal.Instant.from(instant)
      : Temporal.Instant.fromEpochMilliseconds(instant.getTime());
  const local = utc.toZonedDateTimeISO(timeZone);
  return { date: local.toPlainDate().toString(), minutes: local.hour * 60 + local.minute };
}

export function campusToUtc(date: string, minutes: number, timeZone = campusTimeZone): Date {
  assertMinute(minutes);
  const local = parseCampusDate(date).toPlainDateTime({
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
  });
  const instant = local.toZonedDateTime(timeZone, { disambiguation: 'reject' });
  return new Date(instant.epochMilliseconds);
}

export function isoWeekday(date: string): number {
  return parseCampusDate(date).dayOfWeek;
}

type WeeklySlot = { weekday: number; effectiveFrom: string; effectiveTo: string };

export function expandWeeklySlots({ weekday, effectiveFrom, effectiveTo }: WeeklySlot): string[] {
  const start = parseCampusDate(effectiveFrom);
  const end = parseCampusDate(effectiveTo);
  if (
    !Number.isInteger(weekday) ||
    weekday < 1 ||
    weekday > 7 ||
    Temporal.PlainDate.compare(start, end) > 0
  ) {
    throw new RangeError('Invalid weekly slot');
  }
  const dates: string[] = [];
  let date = start.add({ days: (weekday - start.dayOfWeek + 7) % 7 });
  while (Temporal.PlainDate.compare(date, end) <= 0) {
    dates.push(date.toString());
    date = date.add({ weeks: 1 });
  }
  return dates;
}

export function assertTimeRange(start: number, end: number): void {
  assertMinute(start);
  assertMinute(end);
  if (start >= end) throw new RangeError('A slot must end later on the same date');
}

export function intervalsOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number,
): boolean {
  assertTimeRange(startA, endA);
  assertTimeRange(startB, endB);
  return startA < endB && startB < endA;
}

export function localDateTime(instant: string, timeZone: string) {
  return Temporal.Instant.from(instant)
    .toZonedDateTimeISO(timeZone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'minute' });
}

export function localDateTimeToUtc(value: string, timeZone: string) {
  return new Date(
    Temporal.PlainDateTime.from(value).toZonedDateTime(timeZone, { disambiguation: 'reject' })
      .epochMilliseconds,
  ).toISOString();
}
