import { expect, it } from 'vitest';
import { z } from 'zod';
import { GET as summary } from '@/app/api/v1/reports/[kind]/route';
import { GET as exportCsv } from '@/app/api/v1/reports/[kind]/export/route';
import { GET as audit } from '@/app/api/v1/audit/route';
import { models as db } from '@/lib/db/modelRegistry';
import { demoApi } from '../helpers/demoApi';
const request = demoApi('reports-test');
const ctx = (kind: string) => ({ params: Promise.resolve({ kind }) });
const report = z.object({
  data: z.object({
    total: z.number(),
    rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
  }),
});
it('scopes reports, derives published data, sanitizes export and audits it', async () => {
  const cs = await db.courses.findOne({ code: 'CS201' }).orFail();
  const offering = await db.offerings.findOne({ courseId: cs._id }).orFail();
  const ee = await db.courses.findOne({ code: 'EE201' }).orFail();
  const foreign = await db.offerings.findOne({ courseId: ee._id }).orFail();
  const student = await db.users.findOne({ email: 'student01@example.test' }).orFail();
  await db.users.updateOne(
    { _id: student._id },
    { $set: { fullName: '=HYPERLINK("https://evil.test")' } },
  );
  const query = `offeringId=${String(offering._id)}`;
  for (const kind of [
    'enrollment',
    'attendance-risk',
    'results-distribution',
    'finance-aging',
    'cases',
    'qa-participation',
  ]) {
    expect((await summary(await request(`reports/${kind}`, 'student01'), ctx(kind))).status).toBe(
      403,
    );
    expect(
      (await exportCsv(await request(`reports/${kind}/export`, 'student01'), ctx(kind))).status,
    ).toBe(403);
  }
  const response = await summary(
    await request(`reports/enrollment?${query}`, 'admin'),
    ctx('enrollment'),
  );
  expect(response.status).toBe(200);
  const roster = report.parse(await response.json()).data;
  expect(roster.total).toBe(
    await db.enrollments.countDocuments({ offeringId: offering._id, status: 'ENROLLED' }),
  );
  expect(roster.rows.some((r) => r.name === '=HYPERLINK("https://evil.test")')).toBe(true);
  const exported = await exportCsv(
    await request(`reports/enrollment/export?${query}`, 'admin'),
    ctx('enrollment'),
  );
  expect(exported.status).toBe(200);
  expect(exported.headers.get('content-type')).toBe('text/csv; charset=utf-8');
  expect(exported.headers.get('content-disposition')).toBe('attachment; filename="enrollment.csv"');
  expect(exported.headers.get('x-content-type-options')).toBe('nosniff');
  expect(exported.headers.get('cache-control')).toBe('no-store');
  expect(await exported.text()).toContain('"\'=HYPERLINK(""https://evil.test"")"');
  const entry = await db.audit
    .findOne({ action: 'report.export', actorId: { $exists: true } })
    .lean()
    .orFail();
  expect(entry.sanitizedDiff).toMatchObject({ kind: 'enrollment', rowCount: roster.total });
  expect(JSON.stringify(entry.sanitizedDiff)).not.toContain('HYPERLINK');
  const risk = report.parse(
    await (
      await summary(
        await request(`reports/attendance-risk?${query}`, 'admin'),
        ctx('attendance-risk'),
      )
    ).json(),
  ).data;
  expect(risk.rows.some((r) => r.roll === 'STUDENT02' && r.percentage === '60.00%')).toBe(true);
  const results = report.parse(
    await (
      await summary(
        await request(`reports/results-distribution?${query}`, 'admin'),
        ctx('results-distribution'),
      )
    ).json(),
  ).data;
  expect(results.rows.reduce((n, row) => n + Number(row.count), 0)).toBe(
    await db.results.countDocuments({ offeringId: offering._id, current: true }),
  );
  const finance = report.parse(
    await (
      await summary(await request('reports/finance-aging', 'admin'), ctx('finance-aging'))
    ).json(),
  ).data;
  expect(finance.rows.reduce((n, row) => n + Number(row.amountMinor), 0)).toBe(
    (await db.invoices.find({ state: 'ISSUED', live: true }).lean()).reduce(
      (n, row) => n + row.totalMinor,
      0,
    ),
  );
  const cases = report.parse(
    await (await summary(await request('reports/cases', 'admin'), ctx('cases'))).json(),
  ).data;
  expect(cases.total).toBe(await db.cases.countDocuments());
  const qa: unknown = await (
    await summary(await request('reports/qa-participation', 'admin'), ctx('qa-participation'))
  ).json();
  expect(JSON.stringify(qa)).not.toMatch(/studentId|ratings|answers/i);
  expect(
    (
      await summary(
        await request(`reports/enrollment?offeringId=${String(foreign._id)}`, 'teacher.ali'),
        ctx('enrollment'),
      )
    ).status,
  ).toBe(403);
  expect(
    (await summary(await request('reports/finance-aging', 'teacher.ali'), ctx('finance-aging')))
      .status,
  ).toBe(403);
  expect(
    (
      await summary(
        await request('reports/attendance-risk', 'staff.registrar'),
        ctx('attendance-risk'),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await summary(
        await request(
          `reports/enrollment?departmentId=${String(foreign.departmentId)}`,
          'staff.registrar',
        ),
        ctx('enrollment'),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await exportCsv(
        await request('reports/enrollment/export', 'staff.registrar'),
        ctx('enrollment'),
      )
    ).status,
  ).toBe(403);
  expect(
    (await summary(await request('reports/enrollment?unexpected=1', 'admin'), ctx('enrollment')))
      .status,
  ).toBe(422);
  for (const user of ['student01', 'teacher.ali', 'staff.registrar'])
    expect((await audit(await request('audit', user))).status).toBe(403);
  await new db.audit({
    actorId: student._id,
    action: 'test.redact',
    entity: 'users',
    entityId: student._id,
    requestId: 'redaction-test',
    sanitizedDiff: {
      nested: {
        passwordHash: 'PRIVATE',
        child: [{ csrfToken: 'PRIVATE', answers: [5], harmless: 'visible' }],
      },
    },
  }).save();
  const logs = await audit(await request('audit?action=test.redact', 'admin'));
  expect(logs.status).toBe(200);
  const text = await logs.text();
  expect(text).toContain('[REDACTED]');
  expect(text).toContain('visible');
  expect(text).not.toContain('PRIVATE');
}, 30000);
