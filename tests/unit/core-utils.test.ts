import { describe, expect, it, vi } from 'vitest';
import { parseEnv } from '@/lib/config/env';
import {
  allocateInstallmentsFifo,
  assertSafeMinorUnits,
  calculateAttendancePercentage,
  calculateGpa,
  calculateWeightedScore,
  lookupGrade,
  roundHalfUp,
} from '@/lib/decimal';
import { failError, okList, okSingle, sanitizeCsvCell } from '@/lib/http/envelope';
import { AppError } from '@/lib/http/errors';
import { log } from '@/lib/http/logger';
import {
  campusToUtc,
  expandWeeklySlots,
  intervalsOverlap,
  isoWeekday,
  localDateTime,
  localDateTimeToUtc,
  utcToCampus,
} from '@/lib/time';
import { campusToUtc as serverToUtc, utcToCampus as serverToCampus } from '@/lib/time/server';

describe('academic calculations', () => {
  it('reproduces the SRS marks, credit-weighted GPA and cumulative GPA', () => {
    const score = calculateWeightedScore([
      { score: '8.00', max: 10, weight: 10 },
      { score: 18, max: 20, weight: 20 },
      { score: 21, max: 30, weight: 30 },
      { score: 32, max: 40, weight: 40 },
    ]);
    expect(score.toString()).toBe('79');
    const band = lookupGrade(score);
    expect(band).toMatchObject({ letter: 'B+', points: '3.30' });
    const term = [
      { points: band.points, credits: 3 },
      { points: '4.00', credits: 2 },
    ];
    const gpa = calculateGpa(term);
    const cgpa = calculateGpa([...term, { points: '3.00', credits: 3 }]);
    expect(gpa && roundHalfUp(gpa)).toBe('3.58');
    expect(cgpa && roundHalfUp(cgpa)).toBe('3.36');
    expect(calculateGpa([])).toBeNull();
  });

  it('selects bands before display rounding and keeps explicit zero scores', () => {
    const score = calculateWeightedScore([{ score: '74.995', max: 100, weight: 100 }]);
    expect(roundHalfUp(score, 2)).toBe('75.00');
    expect(lookupGrade(score).letter).toBe('B');
    expect(lookupGrade(75).letter).toBe('B+');
    expect(calculateWeightedScore([{ score: 0, max: 1, weight: 100 }]).isZero()).toBe(true);
    expect(
      calculateGpa([
        { points: 0, credits: 3 },
        { points: 4, credits: 3 },
      ])?.toString(),
    ).toBe('2');
  });

  it('rejects invalid marks, weights and credit loads', () => {
    for (const item of [
      { score: 1, max: 0, weight: 100 },
      { score: 2, max: 1, weight: 100 },
      { score: NaN, max: 1, weight: 100 },
      { score: 1, max: 1, weight: '99.999' },
    ])
      expect(() => calculateWeightedScore([item])).toThrow();
    expect(() => calculateGpa([{ points: 4, credits: 0 }])).toThrow();
  });

  it('alerts only below the unrounded attendance threshold', () => {
    expect(calculateAttendancePercentage(3, 4)).toMatchObject({
      display: '75.00%',
      belowThreshold: false,
    });
    expect(calculateAttendancePercentage(3, 5)).toMatchObject({
      display: '60.00%',
      belowThreshold: true,
    });
    expect(calculateAttendancePercentage(4, 5).belowThreshold).toBe(false);
    expect(calculateAttendancePercentage(74_999, 100_000)).toMatchObject({
      display: '75.00%',
      belowThreshold: true,
    });
    expect(calculateAttendancePercentage(3, 5, 60).ratio?.toString()).toBe('0.6');
    expect(calculateAttendancePercentage(0, 0)).toMatchObject({
      ratio: null,
      display: 'Not recorded',
      belowThreshold: false,
    });
    expect(() => calculateAttendancePercentage(6, 5)).toThrow();
  });
});

describe('PKR ledger projections', () => {
  const schedule = [
    { key: 'B', dueDate: '2026-12-12', amountMinor: 3_000_000 },
    { key: 'A', dueDate: '2026-11-12', amountMinor: 2_000_000 },
  ];

  it('allocates by due date and recomputes from net receipts after reversal', () => {
    expect(allocateInstallmentsFifo(schedule, 0).paymentStatus).toBe('UNPAID');
    const first = allocateInstallmentsFifo(schedule, 2_500_000);
    expect(first).toMatchObject({
      totalMinor: 5_000_000,
      paymentStatus: 'PARTIAL',
      balanceMinor: 2_500_000,
      installments: [
        { key: 'A', paidMinor: 2_000_000, balanceMinor: 0 },
        { key: 'B', paidMinor: 500_000, balanceMinor: 2_500_000 },
      ],
    });
    const settled = allocateInstallmentsFifo(schedule, first.netReceiptsMinor + 2_500_000);
    expect(settled).toMatchObject({ paymentStatus: 'PAID', balanceMinor: 0 });
    expect(allocateInstallmentsFifo(schedule, settled.netReceiptsMinor - 2_500_000)).toEqual(first);
    expect(schedule[0]?.key).toBe('B');
  });

  it('rejects unsafe paisa, total overflow and overpayments', () => {
    for (const n of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => {
        assertSafeMinorUnits(n);
      }).toThrow();
    }
    const extra = { dueDate: '2027-01-01', amountMinor: Number.MAX_SAFE_INTEGER };
    expect(() => allocateInstallmentsFifo([...schedule, extra], 0)).toThrow();
    expect(() => allocateInstallmentsFifo(schedule, 5_000_001)).toThrow();
  });
});

describe('campus dates and slots', () => {
  it('round-trips midnight and the last local minute across UTC dates', () => {
    expect(utcToCampus('2026-12-13T19:00:00Z')).toEqual({ date: '2026-12-14', minutes: 0 });
    expect(campusToUtc('2026-12-14', 0).toISOString()).toBe('2026-12-13T19:00:00.000Z');
    expect(utcToCampus(campusToUtc('2024-02-29', 1439))).toEqual({
      date: '2024-02-29',
      minutes: 1439,
    });
    expect(() => campusToUtc('2025-02-29', 0)).toThrow();
    expect(() => campusToUtc('2026-12-14', 1440)).toThrow();
    expect(() => campusToUtc('2026-03-08', 150, 'America/New_York')).toThrow();
  });

  it('expands only the requested ISO weekday, including both endpoints', () => {
    expect(isoWeekday('2026-12-13')).toBe(7);
    expect(isoWeekday('2026-12-14')).toBe(1);
    expect(
      expandWeeklySlots({ weekday: 1, effectiveFrom: '2026-12-14', effectiveTo: '2026-12-28' }),
    ).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
  });

  it('permits adjacency, blocks a 09:55 overlap and rejects overnight sessions', () => {
    expect(intervalsOverlap(540, 600, 600, 660)).toBe(false);
    expect(intervalsOverlap(540, 600, 595, 660)).toBe(true);
    expect(() => intervalsOverlap(1380, 30, 600, 660)).toThrow();
  });
});

describe('HTTP, configuration and diagnostics', () => {
  const requestId = 'core-test';
  const env = {
    APP_ENV: 'production',
    DEMO_MODE: 'false',
    APP_ORIGIN: 'https://campus.example.test',
    MONGODB_URI: 'mongodb://mongo:27017/campus_atlas?replicaSet=rs0',
    SESSION_SECRET: 'x'.repeat(32),
    BOOTSTRAP_ADMIN_EMAIL: 'admin@example.test',
  };

  it('parses booleans explicitly and fails closed in production', () => {
    const parsed = parseEnv(env);
    expect(parsed.DEMO_MODE).toBe(false);
    expect(parsed.TZ).toBe('Asia/Karachi');
    expect(JSON.stringify(parsed)).not.toContain(env.SESSION_SECRET);
    expect(JSON.stringify(parsed)).not.toContain(env.MONGODB_URI);
    for (const invalid of [
      { DEMO_MODE: 'true' },
      { DEMO_MODE: 'yes' },
      { BOOTSTRAP_ADMIN_EMAIL: '' },
      { SESSION_SECRET: '' },
      { APP_ORIGIN: 'https://campus.example.test/path' },
      { MONGODB_URI: 'invalid' },
    ]) {
      expect(() => parseEnv({ ...env, ...invalid })).toThrow('Invalid server configuration');
    }
  });

  it('resolves APP_TZ, TZ and invalid runtime values safely', () => {
    expect(parseEnv({ ...env, APP_TZ: 'America/New_York', TZ: 'Asia/Karachi' }).TZ).toBe(
      'America/New_York',
    );
    expect(parseEnv({ ...env, APP_TZ: 'bad', TZ: 'Europe/London' }).TZ).toBe('Europe/London');
    expect(parseEnv({ ...env, APP_TZ: '', TZ: 'Asia/Karachi' }).TZ).toBe('Asia/Karachi');
    expect(parseEnv({ ...env, TZ: ':UTC' }).TZ).toBe('Asia/Karachi');
    expect(parseEnv({ ...env, TZ: 'Invalid/Zone' }).TZ).toBe('Asia/Karachi');
    expect(parseEnv({ ...env, TZ: '+05:00' }).TZ).toBe('Asia/Karachi');
    expect(parseEnv({ ...env, TZ: 'UTC' }).TZ).toBe('UTC');
  });

  it('uses the resolved server zone while honoring explicit term zones', () => {
    vi.stubEnv('APP_TZ', 'America/New_York');
    vi.stubEnv('TZ', ':UTC');
    try {
      expect(serverToCampus('2026-07-01T02:00:00Z').date).toBe('2026-06-30');
      expect(serverToCampus('2026-07-01T02:00:00Z', 'Asia/Karachi').date).toBe('2026-07-01');
      expect(serverToUtc('2026-07-01', 0).toISOString()).toBe('2026-07-01T04:00:00.000Z');
      expect(localDateTime('2026-07-01T04:00:00Z', 'America/New_York')).toBe('2026-07-01T00:00');
      expect(localDateTimeToUtc('2026-07-01T00:00', 'America/New_York')).toBe(
        '2026-07-01T04:00:00.000Z',
      );
      expect(() => localDateTimeToUtc('2026-03-08T02:30', 'America/New_York')).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('logs only operational fields, never nested credentials or feedback', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('SESSION_SECRET', env.SESSION_SECRET);
    try {
      log('error', 'request.failed', {
        requestId,
        durationMs: 12,
        cookie: 'private',
        password: 'private',
        token: 'private',
        qaAnswers: [{ value: 'private' }],
        headers: { 'X-CSRF-Token': 'private' },
        code: env.MONGODB_URI,
        outcome: env.SESSION_SECRET,
      });
    } finally {
      vi.unstubAllEnvs();
    }
    const line: unknown = output.mock.calls[0]?.[0];
    expect(line).toContain(requestId);
    expect(line).not.toContain('private');
    expect(line).not.toContain(env.MONGODB_URI);
    expect(line).not.toContain(env.SESSION_SECRET);
  });

  it('neutralizes every risky CSV prefix without changing ordinary text', () => {
    for (const prefix of ['=', '+', '-', '@', '\t', '\r'])
      expect(sanitizeCsvCell(`${prefix}cell`)).toBe(`'${prefix}cell`);
    expect(sanitizeCsvCell('CS-101')).toBe('CS-101');
  });

  it('returns correlated single and paginated envelopes', async () => {
    const meta = { requestId, page: 2, pageSize: 25, total: 26 };
    const single = okSingle({ id: 1 }, requestId);
    const list = okList([26], meta);
    for (const response of [single, list])
      expect(response.headers.get('X-Request-Id')).toBe(requestId);
    expect(await single.json()).toEqual({ data: { id: 1 }, meta: { requestId } });
    expect(await list.json()).toEqual({ data: [26], meta });
  });

  it('projects safe validation details but never an exception or stack', async () => {
    const fields = { credits: 'Out of range' };
    const invalid = failError(
      new AppError('VALIDATION_FAILED', 'Check credits.', fields),
      requestId,
    );
    expect(invalid.status).toBe(422);
    expect(invalid.headers.get('X-Request-Id')).toBe(requestId);
    expect(await invalid.json()).toStrictEqual({
      error: { code: 'VALIDATION_FAILED', message: 'Check credits.', fields, requestId },
    });
    const failure = failError(new Error(env.MONGODB_URI), requestId);
    expect(failure.status).toBe(500);
    expect(await failure.json()).toStrictEqual({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', requestId },
    });
    expect(failError(new AppError('STALE_VERSION'), requestId).status).toBe(412);
    expect(failError(new AppError('PRECONDITION_REQUIRED'), requestId).status).toBe(428);
    expect(failError(new AppError('SERVICE_UNAVAILABLE'), requestId).status).toBe(503);
  });
});
