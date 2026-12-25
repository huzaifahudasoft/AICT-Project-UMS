import 'server-only';
import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { maxCsvRows, stringifySafeCsv } from '@/lib/csv';
import { models as db } from '@/lib/db/modelRegistry';
import { allocateInstallmentsFifo, calculateAttendancePercentage } from '@/lib/decimal';
import { AppError } from '@/lib/http/errors';
import { campusToUtc, parseCampusDate, utcToCampus } from '@/lib/time/server';
import type { Principal } from '@/modules/auth/service';
import { reportKind, reportQuery } from './dto';
import { requireReport } from './policy';
type Kind = z.infer<typeof reportKind>;
type Query = z.infer<typeof reportQuery>;
type Cell = string | number | null;
type Row = Record<string, Cell>;
function bounds(q: Query) {
  return {
    ...(q.from && { $gte: campusToUtc(q.from, 0).getTime() }),
    ...(q.to && {
      $lt: campusToUtc(parseCampusDate(q.to).add({ days: 1 }).toString(), 0).getTime(),
    }),
  };
}
function cap<T>(rows: T[]) {
  if (rows.length > maxCsvRows) throw new AppError('EXPORT_TOO_LARGE');
  return rows;
}
function pkr(value: number) {
  return `PKR ${String(Math.floor(value / 100))}.${String(value % 100).padStart(2, '0')}`;
}
async function sections(actor: Principal, q: Query) {
  if (q.offeringId) {
    const selected = await db.offerings.findById(q.offeringId).lean();
    if (!selected) throw new AppError('NOT_FOUND');
    if (actor.user.role === 'TEACHER' && !selected.teacherId.equals(actor.user._id))
      throw new AppError('FORBIDDEN');
    if (actor.user.role === 'STAFF' && !selected.departmentId.equals(actor.user.departmentId))
      throw new AppError('FORBIDDEN');
    if (q.departmentId && String(selected.departmentId) !== q.departmentId)
      throw new AppError('FORBIDDEN');
  }
  const filter = {
    ...(q.termId && { termId: q.termId }),
    ...(q.departmentId && { departmentId: q.departmentId }),
    ...(q.offeringId && { _id: q.offeringId }),
    ...(actor.user.role === 'TEACHER' && { teacherId: actor.user._id }),
    ...(actor.user.role === 'STAFF' && { departmentId: actor.user.departmentId }),
  };
  return cap(
    await db.offerings
      .find(filter)
      .limit(maxCsvRows + 1)
      .lean(),
  );
}
export async function getReportSummary(actor: Principal, kind: Kind, q: Query, exporting = false) {
  requireReport(actor, kind, q.departmentId, exporting);
  if (q.offeringId && ['finance-aging', 'cases'].includes(kind))
    throw new AppError('VALIDATION_FAILED', 'Offering filter does not apply to this report.');
  if (q.termId && kind === 'cases')
    throw new AppError('VALIDATION_FAILED', 'Term filter does not apply to cases.');
  const generatedAt = new Date();
  const dateRange = bounds(q);
  const hasDates = !!(q.from || q.to);
  const departmentId =
    actor.user.role === 'STAFF' ? String(actor.user.departmentId) : q.departmentId;
  let rows: Row[];
  if (kind === 'finance-aging') {
    const invoices = cap(
      await db.invoices
        .find({
          state: 'ISSUED',
          live: true,
          ...(q.termId && { termId: q.termId }),
          ...(departmentId && { departmentId }),
          ...(hasDates && { issuedAt: dateRange }),
        })
        .limit(maxCsvRows + 1)
        .lean(),
    );
    const receipts = await db.receipts
      .find(
        { invoiceId: { $in: invoices.map((i) => i._id) }, reversedAt: null },
        'invoiceId amountMinor',
      )
      .lean();
    const today = utcToCampus(generatedAt).date;
    rows = invoices.map((invoice) => {
      const paid = receipts
        .filter((r) => r.invoiceId.equals(invoice._id))
        .reduce((sum, r) => sum + r.amountMinor, 0);
      const ledger = allocateInstallmentsFifo(invoice.installments, paid);
      const overdueMinor = ledger.installments
        .filter((i) => i.dueDate < today)
        .reduce((sum, i) => sum + i.balanceMinor, 0);
      return {
        invoiceId: String(invoice._id),
        voucherNo: invoice.voucherNo ?? '',
        amountMinor: invoice.totalMinor,
        collectedMinor: paid,
        outstandingMinor: ledger.balanceMinor,
        overdueMinor,
        amountPKR: pkr(invoice.totalMinor),
        collectedPKR: pkr(paid),
        outstandingPKR: pkr(ledger.balanceMinor),
        overduePKR: pkr(overdueMinor),
      };
    });
  } else if (kind === 'cases') {
    const cases = cap(
      await db.cases
        .find(
          { ...(departmentId && { departmentId }), ...(hasDates && { createdAt: dateRange }) },
          'caseNo type subject status departmentId createdAt',
        )
        .limit(maxCsvRows + 1)
        .lean(),
    );
    rows = cases.map((c) => ({
      caseNo: c.caseNo,
      type: c.type,
      subject: c.subject,
      status: c.status,
      departmentId: String(c.departmentId),
      createdAt: c.createdAt.toISOString(),
    }));
  } else {
    const offerings = await sections(actor, q);
    const ids = offerings.map((o) => o._id);
    const courses = await db.courses
      .find({ _id: { $in: offerings.map((o) => o.courseId) } }, 'code')
      .lean();
    const label = (id: string) => {
      const offering = offerings.find((o) => String(o._id) === id);
      return {
        offeringId: id,
        courseCode: courses.find((c) => c._id.equals(offering?.courseId))?.code ?? '',
        section: offering?.section ?? '',
      };
    };
    if (kind === 'enrollment') {
      const enrollments = cap(
        await db.enrollments
          .find({
            offeringId: { $in: ids },
            status: 'ENROLLED',
            ...(hasDates && { enrolledAt: dateRange }),
          })
          .limit(maxCsvRows + 1)
          .lean(),
      );
      const students = await db.users
        .find({ _id: { $in: enrollments.map((e) => e.studentId) } }, 'fullName rollOrEmpId')
        .lean();
      rows = enrollments.map((e) => {
        const user = students.find((u) => u._id.equals(e.studentId));
        return {
          ...label(String(e.offeringId)),
          studentId: String(e.studentId),
          name: user?.fullName ?? '',
          roll: user?.rollOrEmpId ?? '',
          enrolledAt: e.enrolledAt.toISOString(),
        };
      });
    } else if (kind === 'attendance-risk') {
      const enrollments = cap(
        await db.enrollments
          .find({ offeringId: { $in: ids }, status: 'ENROLLED' })
          .limit(maxCsvRows + 1)
          .lean(),
      );
      const meetings = await db.meetings
        .find(
          {
            offeringId: { $in: ids },
            submittedAt: { $ne: null },
            ...(hasDates && {
              date: { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) },
            }),
          },
          '_id offeringId',
        )
        .lean();
      const entries = await db.attendance
        .find(
          {
            enrollmentId: { $in: enrollments.map((e) => e._id) },
            meetingId: { $in: meetings.map((m) => m._id) },
          },
          'enrollmentId status',
        )
        .lean();
      const students = await db.users
        .find({ _id: { $in: enrollments.map((e) => e.studentId) } }, 'fullName rollOrEmpId')
        .lean();
      const terms = await db.terms
        .find({ _id: { $in: offerings.map((o) => o.termId) } }, 'policyId')
        .lean();
      const policies = await db.policies
        .find({ _id: { $in: terms.map((t) => t.policyId) } }, 'threshold')
        .lean();
      rows = enrollments.flatMap((e) => {
        const records = entries.filter((a) => a.enrollmentId.equals(e._id));
        const present = records.filter((a) => a.status === 'PRESENT').length;
        const off = offerings.find((o) => o._id.equals(e.offeringId));
        const term = terms.find((t) => t._id.equals(off?.termId));
        const threshold =
          policies.find((p) => p._id.equals(term?.policyId))?.threshold.toString() ?? '75';
        const metric = calculateAttendancePercentage(present, records.length, threshold);
        const user = students.find((u) => u._id.equals(e.studentId));
        return metric.belowThreshold
          ? [
              {
                ...label(String(e.offeringId)),
                name: user?.fullName ?? '',
                roll: user?.rollOrEmpId ?? '',
                present,
                total: records.length,
                percentage: metric.display,
                threshold,
              },
            ]
          : [];
      });
    } else if (kind === 'results-distribution') {
      const results = cap(
        await db.results
          .find(
            {
              offeringId: { $in: ids },
              current: true,
              ...(hasDates && { publishedAt: dateRange }),
            },
            'offeringId letter',
          )
          .limit(maxCsvRows + 1)
          .lean(),
      );
      const groups = new Map<string, number>();
      for (const r of results) {
        const key = `${String(r.offeringId)}|${r.letter}`;
        groups.set(key, (groups.get(key) ?? 0) + 1);
      }
      rows = [...groups].map(([key, count]) => {
        const [id, grade] = key.split('|');
        return { ...label(id ?? ''), grade: grade ?? '', count };
      });
    } else {
      const forms = cap(
        await db.qaForms
          .find({ offeringId: { $in: ids }, ...(hasDates && { closesAt: dateRange }) })
          .limit(maxCsvRows + 1)
          .lean(),
      );
      rows = await Promise.all(
        forms.map(async (form) => {
          const enrollmentCount = await db.enrollments.countDocuments({
            offeringId: form.offeringId,
            status: 'ENROLLED',
          });
          const count = await db.qaParticipation.countDocuments({ formId: form._id });
          const suppressed = form.closesAt > generatedAt || count < Math.max(5, form.minimum);
          return {
            ...label(String(form.offeringId)),
            formId: String(form._id),
            minimum: form.minimum,
            suppressed: suppressed ? 'Yes' : 'No',
            participationCount: suppressed ? null : count,
            eligibleCount: suppressed ? null : enrollmentCount,
            participationRate:
              suppressed || !enrollmentCount
                ? null
                : `${new Decimal(count).times(100).div(enrollmentCount).toFixed(2, Decimal.ROUND_HALF_UP)}%`,
          };
        }),
      );
    }
  }
  return {
    kind,
    generatedAt: generatedAt.toISOString(),
    filters: q,
    rows: cap(rows),
    total: rows.length,
  };
}
export async function exportReportCsv(actor: Principal, kind: Kind, q: Query, requestId: string) {
  const report = await getReportSummary(actor, kind, q, true);
  const columns: Record<Kind, string[]> = {
    enrollment: ['offeringId', 'courseCode', 'section', 'studentId', 'name', 'roll', 'enrolledAt'],
    'attendance-risk': [
      'offeringId',
      'courseCode',
      'section',
      'name',
      'roll',
      'present',
      'total',
      'percentage',
      'threshold',
    ],
    'results-distribution': ['offeringId', 'courseCode', 'section', 'grade', 'count'],
    'finance-aging': [
      'invoiceId',
      'voucherNo',
      'amountMinor',
      'collectedMinor',
      'outstandingMinor',
      'overdueMinor',
      'amountPKR',
      'collectedPKR',
      'outstandingPKR',
      'overduePKR',
    ],
    cases: ['caseNo', 'type', 'subject', 'status', 'departmentId', 'createdAt'],
    'qa-participation': [
      'offeringId',
      'courseCode',
      'section',
      'formId',
      'minimum',
      'suppressed',
      'participationCount',
      'eligibleCount',
      'participationRate',
    ],
  };
  const headers = columns[kind];
  const csv = stringifySafeCsv(
    ['generatedAt', 'filters', ...headers],
    report.rows.map((row) => [
      report.generatedAt,
      JSON.stringify(q),
      ...headers.map((key) => row[key] ?? null),
    ]),
  );
  await new db.audit({
    actorId: actor.user._id,
    action: 'report.export',
    entity: 'reports',
    entityId: actor.user._id,
    requestId,
    sanitizedDiff: { kind, filters: q, rowCount: report.rows.length },
  }).save();
  return csv;
}
