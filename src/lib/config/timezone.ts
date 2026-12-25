import 'server-only';

export const defaultTimeZone = 'Asia/Karachi';

export function resolveTimeZone(source: Record<string, string | undefined>) {
  for (const candidate of [source.APP_TZ, source.TZ]) {
    const timeZone = candidate?.trim();
    if (!timeZone || /^[+-]/.test(timeZone)) continue;
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return timeZone;
    } catch {
      // Ignore invalid runtime values such as Vercel's :UTC.
    }
  }
  return defaultTimeZone;
}
