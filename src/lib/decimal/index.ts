import { Decimal } from 'decimal.js';
import { parseCampusDate } from '@/lib/time';

const D = Decimal.clone({ precision: 80 });
type Value = Decimal.Value;

function decimal(value: Value): Decimal {
  const n = new D(value);
  if (!n.isFinite()) throw new RangeError('Expected a finite decimal');
  return n;
}

export function roundHalfUp(value: Value, places = 2): string {
  return decimal(value).toFixed(places, Decimal.ROUND_HALF_UP);
}

export function assertSafeMinorUnits(n: number): void {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError('Expected non-negative integer paisa');
}

type Installment = { dueDate: string; amountMinor: number };

export function allocateInstallmentsFifo<T extends Installment>(
  installments: readonly T[],
  netReceiptsMinor: number,
) {
  assertSafeMinorUnits(netReceiptsMinor);
  if (!installments.length) throw new RangeError('Missing installments');
  const ordered = installments.toSorted((a, b) => a.dueDate.localeCompare(b.dueDate));
  let remaining = netReceiptsMinor;
  let totalMinor = 0;
  const allocated = ordered.map((item, index) => {
    parseCampusDate(item.dueDate);
    assertSafeMinorUnits(item.amountMinor);
    if (item.amountMinor === 0 || item.dueDate === ordered[index - 1]?.dueDate) {
      throw new RangeError('Installments need positive amounts and distinct due dates');
    }
    totalMinor += item.amountMinor;
    assertSafeMinorUnits(totalMinor);
    const paidMinor = Math.min(remaining, item.amountMinor);
    remaining -= paidMinor;
    return { ...item, paidMinor, balanceMinor: item.amountMinor - paidMinor };
  });
  if (remaining > 0) throw new RangeError('Receipts exceed invoice total');
  const balanceMinor = totalMinor - netReceiptsMinor;
  return {
    installments: allocated,
    totalMinor,
    netReceiptsMinor,
    balanceMinor,
    paymentStatus: netReceiptsMinor === 0 ? 'UNPAID' : balanceMinor === 0 ? 'PAID' : 'PARTIAL',
  } as const;
}

type ScoreItem = { score: Value; max: Value; weight: Value };

export function calculateWeightedScore(items: readonly ScoreItem[]): Decimal {
  let numerator = new D(0);
  let denominator = new D(1);
  let weights = new D(0);
  for (const item of items) {
    const score = decimal(item.score);
    const max = decimal(item.max);
    const weight = decimal(item.weight);
    if (max.lte(0) || weight.lte(0) || score.lt(0) || score.gt(max))
      throw new RangeError('Invalid score, maximum or weight');
    // Defer division so recurring item ratios cannot shift a grade boundary.
    numerator = numerator.times(max).plus(score.times(weight).times(denominator));
    denominator = denominator.times(max);
    weights = weights.plus(weight);
  }
  if (!weights.eq(100)) throw new RangeError('Weights must total 100%');
  return numerator.div(denominator);
}

type GradeBand = Readonly<{ min: Value; letter: string; points: string }>;

const defaultBands: readonly GradeBand[] = [
  { min: 85, letter: 'A', points: '4.00' },
  { min: 80, letter: 'A−', points: '3.70' },
  { min: 75, letter: 'B+', points: '3.30' },
  { min: 71, letter: 'B', points: '3.00' },
  { min: 68, letter: 'B−', points: '2.70' },
  { min: 64, letter: 'C+', points: '2.30' },
  { min: 60, letter: 'C', points: '2.00' },
  { min: 50, letter: 'D', points: '1.00' },
  { min: 0, letter: 'F', points: '0.00' },
];

export function lookupGrade(score: Value, bands = defaultBands): GradeBand {
  const total = decimal(score);
  if (total.lt(0) || total.gt(100)) throw new RangeError('Invalid grade percentage');
  let match: GradeBand | undefined;
  for (const band of bands) {
    const min = decimal(band.min);
    if (total.gte(min) && (!match || min.gt(match.min))) match = band;
  }
  if (!match) throw new RangeError('No matching grade band');
  return match;
}

type Attempt = { points: Value; credits: number };

export function calculateGpa(publishedAttempts: readonly Attempt[]): Decimal | null {
  let qualityPoints = new D(0);
  let credits = new D(0);
  for (const attempt of publishedAttempts) {
    const points = decimal(attempt.points);
    if (points.lt(0) || !Number.isSafeInteger(attempt.credits) || attempt.credits <= 0)
      throw new RangeError('Invalid attempt');
    qualityPoints = qualityPoints.plus(points.times(attempt.credits));
    credits = credits.plus(attempt.credits);
  }
  return credits.isZero() ? null : qualityPoints.div(credits);
}

export function calculateAttendancePercentage(
  present: number,
  total: number,
  threshold: Value = 75,
) {
  const minimum = decimal(threshold);
  if (
    !Number.isSafeInteger(present) ||
    !Number.isSafeInteger(total) ||
    present < 0 ||
    present > total ||
    minimum.lt(0) ||
    minimum.gt(100)
  ) {
    throw new RangeError('Invalid attendance counts or threshold');
  }
  if (total === 0)
    return { ratio: null, percentage: null, display: 'Not recorded', belowThreshold: false };
  const scaled = new D(present).times(100);
  const percentage = scaled.div(total);
  return {
    ratio: new D(present).div(total),
    percentage,
    display: `${roundHalfUp(percentage)}%`,
    belowThreshold: scaled.lt(minimum.times(total)),
  };
}
