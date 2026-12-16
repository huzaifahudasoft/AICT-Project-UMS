import { describe, expect, it } from 'vitest';
import {
  draftEdit,
  feeLines,
  installmentList,
  invoiceIssue,
  templateCreate,
} from '@/modules/finance/dto';

describe('invoice request validation', () => {
  const split = [
    { key: 'a', dueDate: '2026-01-01', amountMinor: 2_000_000 },
    { key: 'b', dueDate: '2026-02-01', amountMinor: 3_000_000 },
  ];
  it('accepts integer paisa and rejects unsafe or nonpositive amounts', () => {
    expect(feeLines.safeParse([{ label: 'Tuition', amountMinor: 5_000_000 }]).success).toBe(true);
    for (const amountMinor of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1])
      expect(feeLines.safeParse([{ label: 'Tuition', amountMinor }]).success).toBe(false);
    expect(
      feeLines.safeParse([
        { label: 'a', amountMinor: Number.MAX_SAFE_INTEGER },
        { label: 'b', amountMinor: 1 },
      ]).success,
    ).toBe(false);
  });
  it('validates ordered unique installments and real calendar dates', () => {
    expect(installmentList.safeParse(split).success).toBe(true);
    expect(installmentList.safeParse([split[1], split[0]]).success).toBe(false);
    expect(installmentList.safeParse([split[0], { ...split[1], key: 'a' }]).success).toBe(false);
    expect(installmentList.safeParse([{ ...split[0], dueDate: '2026-02-30' }]).success).toBe(false);
  });
  it('rejects unknown fields and empty patches', () => {
    expect(
      templateCreate.safeParse({
        programId: '507f1f77bcf86cd799439011',
        termId: '507f1f77bcf86cd799439012',
        lines: [{ label: 'Fee', amountMinor: 1 }],
        card: 'x',
      }).success,
    ).toBe(false);
    expect(draftEdit.safeParse({ version: 1 }).success).toBe(false);
    expect(invoiceIssue.safeParse({ installments: split }).success).toBe(true);
  });
});
