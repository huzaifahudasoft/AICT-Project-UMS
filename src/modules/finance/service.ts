import 'server-only';
import { mongo, type ClientSession, type InferSchemaType } from 'mongoose';
import { z } from 'zod';
import { allocateInstallmentsFifo } from '@/lib/decimal';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { idempotentCreate } from '@/lib/http/idempotency';
import { utcToCampus } from '@/lib/time';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { checkVersion } from '@/modules/catalog/policy';
import { editableTerm, lockTerm } from '@/modules/terms/repo';
import {
  draftCreate,
  draftEdit,
  invoiceIssue,
  invoiceSearch,
  invoiceVoid,
  receiptPost,
  receiptReverse,
  templateCreate,
  templateSearch,
} from './dto';
import { financeDepartment, requireFinanceAdmin } from './policy';
import { db, invoice, invoiceTerm, netPaid } from './repo';
import type { invoiceSchema } from './schema';

type Cmd<T> = { actor: Principal; input: T; requestId: string; version?: number | undefined };
type Invoice = InferSchemaType<typeof invoiceSchema> & { _id: import('@/lib/db').DocumentId };
const sum = (rows: readonly { amountMinor: number }[]) =>
  rows.reduce((a, b) => a + b.amountMinor, 0);
function validateTotal(rows: readonly { amountMinor: number }[], total: number) {
  if (!Number.isSafeInteger(total) || sum(rows) !== total)
    throw new AppError('VALIDATION_FAILED', 'Installments must equal the invoice total.');
}
async function audit(
  session: ClientSession,
  actor: Principal,
  requestId: string,
  entity: string,
  id: import('@/lib/db').DocumentId,
  action: string,
  sanitizedDiff: object = {},
) {
  await new db.audit({
    actorId: actor.user._id,
    requestId,
    entity,
    entityId: id,
    action,
    sanitizedDiff,
  }).save({ session });
}
async function authorizeWrite(actor: Principal, termId: string, session: ClientSession) {
  await lockTerm(termId, session);
  await lockIdentity(actor, session);
  return editableTerm(termId, session);
}
const templateView = (r: Awaited<ReturnType<typeof db.feeTemplates.findOne>> & {}) => ({
  id: String(r._id),
  programId: String(r.programId),
  termId: String(r.termId),
  revision: r.revision,
  version: r.version,
  lines: r.lines.map(({ label, amountMinor }) => ({ label, amountMinor })),
});
export async function listFeeTemplates(actor: Principal, input: z.infer<typeof templateSearch>) {
  const department = financeDepartment(actor, 'finance.draft', input.departmentId);
  if (department && input.programId) {
    const program = await db.programs.findById(input.programId).lean();
    if (program && String(program.departmentId) !== department) throw new AppError('FORBIDDEN');
  }
  const programs = department
    ? await db.programs.find({ departmentId: department }, '_id').lean()
    : null;
  const where = {
    ...(input.programId
      ? { programId: input.programId }
      : programs
        ? { programId: { $in: programs.map((p) => p._id) } }
        : {}),
    ...(input.termId && { termId: input.termId }),
  };
  const [rows, total] = await Promise.all([
    db.feeTemplates
      .find(where)
      .sort({ revision: -1, _id: 1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize),
    db.feeTemplates.countDocuments(where),
  ]);
  return { data: rows.map(templateView), total };
}
export async function createFeeTemplate({
  actor,
  input,
  requestId,
}: Cmd<z.infer<typeof templateCreate>>) {
  requireFinanceAdmin(actor);
  return withTransaction(async (session) => {
    await authorizeWrite(actor, input.termId, session);
    if (!(await db.programs.exists({ _id: input.programId }).session(session)))
      throw new AppError('NOT_FOUND');
    const last = await db.feeTemplates
      .findOne({ programId: input.programId, termId: input.termId })
      .sort({ revision: -1 })
      .session(session)
      .lean();
    const row = await new db.feeTemplates({ ...input, revision: (last?.revision ?? 0) + 1 }).save({
      session,
    });
    await audit(session, actor, requestId, 'feeTemplates', row._id, 'finance.template.create', {
      revision: row.revision,
    });
    return templateView(row);
  });
}
async function project(row: Invoice, session: ClientSession | null = null) {
  const paid = await netPaid(String(row._id), session);
  const allocations = allocateInstallmentsFifo(
    row.installments.map(({ key, dueDate, amountMinor }) => ({ key, dueDate, amountMinor })),
    paid,
  );
  const term = await db.terms.findById(row.termId, 'timezone').session(session).lean();
  const today = utcToCampus(new Date(), term?.timezone).date;
  return {
    id: String(row._id),
    studentId: String(row.studentId),
    termId: String(row.termId),
    departmentId: String(row.departmentId),
    templateId: String(row.templateId),
    creatorId: String(row.creatorId),
    state: row.state,
    live: row.live,
    version: row.version,
    currency: 'PKR',
    lines: row.lines.map(({ label, amountMinor }) => ({ label, amountMinor })),
    totalMinor: row.totalMinor,
    installments: allocations.installments.map(({ key, dueDate, amountMinor }) => ({
      key,
      dueDate,
      amountMinor,
    })),
    voucherNo: row.voucherNo ?? null,
    snapshot: (row.snapshot ?? null) as unknown,
    issuedAt: row.issuedAt?.toISOString() ?? null,
    issuedBy: row.issuedBy ? String(row.issuedBy) : null,
    voidReason: row.voidReason ?? null,
    netPaidMinor: paid,
    balanceMinor: row.totalMinor - paid,
    paymentStatus: row.state === 'DRAFT' ? null : allocations.paymentStatus,
    installmentAllocations: allocations.installments.map((item) => ({
      ...item,
      paymentStatus: item.paidMinor === 0 ? 'UNPAID' : item.balanceMinor === 0 ? 'PAID' : 'PARTIAL',
    })),
    overdue:
      row.state === 'ISSUED' &&
      allocations.installments.some((i) => today > i.dueDate && i.balanceMinor > 0),
  };
}
export async function createInvoiceDraft({
  actor,
  input,
  requestId,
}: Cmd<z.infer<typeof draftCreate>>) {
  const dept = financeDepartment(actor, 'finance.draft');
  return withTransaction(async (session) => {
    const term = await authorizeWrite(actor, input.termId, session);
    const student = await db.users
      .findOne({ _id: input.studentId, role: 'STUDENT', status: 'ACTIVE' })
      .session(session)
      .lean();
    if (!student || !student.programId || !student.departmentId) throw new AppError('NOT_FOUND');
    if (dept && dept !== String(student.departmentId)) throw new AppError('FORBIDDEN');
    if (
      await db.invoices
        .exists({ studentId: student._id, termId: term._id, live: true })
        .session(session)
    )
      throw new AppError('DUPLICATE');
    const template = await db.feeTemplates
      .findOne({ programId: student.programId, termId: term._id })
      .sort({ revision: -1 })
      .session(session)
      .lean();
    if (!template) throw new AppError('NOT_FOUND', 'No fee template is configured.');
    const lines = template.lines.map(({ label, amountMinor }) => ({ label, amountMinor }));
    const totalMinor = sum(lines);
    if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0)
      throw new AppError('VALIDATION_FAILED');
    const row = await new db.invoices({
      studentId: student._id,
      termId: term._id,
      departmentId: student.departmentId,
      templateId: template._id,
      creatorId: actor.user._id,
      lines,
      totalMinor,
      installments: [{ key: 'inst-1', dueDate: term.endDate, amountMinor: totalMinor }],
      state: 'DRAFT',
      live: true,
    }).save({ session });
    await audit(session, actor, requestId, 'invoices', row._id, 'finance.invoice.draft');
    return project(row, session);
  });
}
export async function updateInvoiceDraft(
  { actor, input, requestId, version }: Cmd<z.infer<typeof draftEdit>>,
  id: string,
) {
  requireFinanceAdmin(actor);
  const termId = await invoiceTerm(id);
  return withTransaction(async (session) => {
    await authorizeWrite(actor, termId, session);
    const row = await invoice(id, session);
    if (row.state !== 'DRAFT' || !row.live) throw new AppError('CONFLICT');
    if (input.version !== undefined && version !== undefined && input.version !== version)
      throw new AppError('VALIDATION_FAILED');
    checkVersion(row.version, version ?? input.version);
    const lines = input.lines ?? row.lines;
    const total = sum(lines);
    const installments = input.installments ?? row.installments;
    validateTotal(installments, total);
    row.set({ lines, totalMinor: total, installments, version: row.version + 1 });
    await row.save({ session });
    await audit(session, actor, requestId, 'invoices', row._id, 'finance.invoice.edit', {
      version: row.version,
    });
    return project(row, session);
  });
}
const issuedResponse = z.object({ id: z.string(), voucherNo: z.string(), version: z.number() });
export async function issueInvoice(
  { actor, input, requestId }: Cmd<z.infer<typeof invoiceIssue>>,
  id: string,
  key: string | null,
) {
  requireFinanceAdmin(actor);
  const attempt = idempotentCreate(
    actor.user._id,
    `/api/v1/invoices/${id}/issue`,
    key,
    input,
    issuedResponse,
    200,
  );
  const previous = await attempt.replay();
  if (previous) return previous;
  const termId = await invoiceTerm(id);
  try {
    return await withTransaction(async (session) => {
      const term = await authorizeWrite(actor, termId, session);
      const replay = await attempt.replay(session);
      if (replay) return replay;
      const row = await invoice(id, session);
      if (row.state !== 'DRAFT' || !row.live) throw new AppError('CONFLICT');
      if (input.version !== undefined) checkVersion(row.version, input.version);
      const installments =
        input.installments ??
        row.installments.map(({ key: k, dueDate, amountMinor }) => ({
          key: k,
          dueDate,
          amountMinor,
        }));
      validateTotal(installments, row.totalMinor);
      const student = await db.users.findById(row.studentId).session(session).lean();
      const program =
        student?.programId &&
        (await db.programs.findById(student.programId).session(session).lean());
      if (!student || !program) throw new AppError('NOT_FOUND');
      const setting = await db.settings.findOne({ key: 'branding' }).session(session).lean();
      const counter = await db.counters.findOneAndUpdate(
        { namespace: `voucher:${term.code}` },
        { $inc: { value: 1 } },
        { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true },
      );
      const voucherNo = `VCH-${term.code}-${String(counter.value).padStart(5, '0')}`;
      row.set({
        voucherNo,
        state: 'ISSUED',
        issuedAt: new Date(),
        issuedBy: actor.user._id,
        installments,
        snapshot: {
          institution: z.string().parse(setting?.value ?? 'Campus Atlas'),
          student: { name: student.fullName, rollOrEmpId: student.rollOrEmpId },
          program: { code: program.code, name: program.name },
          term: { code: term.code },
          issuer: { name: actor.user.fullName },
          lines: row.lines.map(({ label, amountMinor }) => ({ label, amountMinor })),
          installments,
        },
        version: row.version + 1,
      });
      await row.save({ session });
      await audit(session, actor, requestId, 'invoices', row._id, 'finance.invoice.issue', {
        voucherNo,
      });
      await new db.outbox({
        eventKey: `invoice-issued:${String(row._id)}`,
        kind: 'INVOICE_ISSUED',
        resourceId: row._id,
        recipientIds: [row.studentId],
        state: 'PENDING',
        attempts: 0,
        nextRunAt: new Date(),
      }).save({ session });
      return attempt.save(
        { id: String(row._id), voucherNo, version: row.version },
        requestId,
        session,
      );
    });
  } catch (error) {
    if (
      error instanceof mongo.MongoError &&
      (error.hasErrorLabel('UnknownTransactionCommitResult') ||
        (error instanceof mongo.MongoServerError && error.code === 11000))
    ) {
      const saved = await attempt.replay();
      if (saved) return saved;
    }
    throw error;
  }
}
export async function voidInvoice(
  { actor, input, requestId }: Cmd<z.infer<typeof invoiceVoid>>,
  id: string,
) {
  requireFinanceAdmin(actor);
  const termId = await invoiceTerm(id);
  return withTransaction(async (session) => {
    await authorizeWrite(actor, termId, session);
    const row = await invoice(id, session);
    if (row.state !== 'ISSUED' || (await netPaid(id, session)) > 0) throw new AppError('CONFLICT');
    row.set({ state: 'VOID', live: false, voidReason: input.reason, version: row.version + 1 });
    await row.save({ session });
    await audit(session, actor, requestId, 'invoices', row._id, 'finance.invoice.void', {
      reason: input.reason,
    });
    return project(row, session);
  });
}
function readScope(actor: Principal, input: z.infer<typeof invoiceSearch>) {
  if (actor.user.role === 'ADMIN')
    return {
      ...(input.departmentId && { departmentId: input.departmentId }),
      ...(input.studentId && { studentId: input.studentId }),
      ...(input.state && { state: input.state }),
    };
  if (actor.user.role === 'STUDENT') {
    if (
      (input.studentId && input.studentId !== String(actor.user._id)) ||
      input.departmentId ||
      (input.state && input.state !== 'ISSUED')
    )
      throw new AppError('FORBIDDEN');
    return { studentId: String(actor.user._id), state: 'ISSUED' as const };
  }
  const draft =
    actor.staff?.grants.includes('finance.draft') && actor.capabilities.includes('finance.draft');
  const departmentId = financeDepartment(
    actor,
    draft ? 'finance.draft' : 'finance.post',
    input.departmentId,
  );
  const allowed: ('DRAFT' | 'ISSUED')[] = draft ? ['DRAFT', 'ISSUED'] : ['ISSUED'];
  if (!departmentId) throw new AppError('FORBIDDEN');
  if (input.state && !allowed.some((state) => state === input.state))
    throw new AppError('FORBIDDEN');
  return {
    departmentId,
    ...(input.studentId && { studentId: input.studentId }),
    state: input.state ?? { $in: allowed },
  };
}
export async function listInvoices(actor: Principal, input: z.infer<typeof invoiceSearch>) {
  const where = { ...readScope(actor, input), ...(input.termId && { termId: input.termId }) };
  if (actor.user.role === 'STAFF' && input.studentId) {
    const student = await db.users.findById(input.studentId).lean();
    if (student && String(student.departmentId) !== actor.staff?.departmentId)
      throw new AppError('FORBIDDEN');
  }
  const [rows, total] = await Promise.all([
    db.invoices
      .find(where)
      .sort({ createdAt: -1, _id: 1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .lean(),
    db.invoices.countDocuments(where),
  ]);
  return { data: await Promise.all(rows.map((r) => project(r))), total };
}
export async function getInvoiceDetail(actor: Principal, id: string) {
  const scope = readScope(actor, { page: 1, pageSize: 1 });
  if (actor.user.role === 'STAFF') {
    const found = await db.invoices.findById(id, 'departmentId').lean();
    if (found && String(found.departmentId) !== actor.staff?.departmentId)
      throw new AppError('FORBIDDEN');
  }
  const row = await db.invoices.findOne({ ...scope, _id: id }).lean();
  if (!row) throw new AppError('NOT_FOUND');
  const receipts = await db.receipts.find({ invoiceId: row._id }).sort({ sequence: 1 }).lean();
  return {
    ...(await project(row)),
    receipts: receipts.map((r) => ({
      id: String(r._id),
      reference: r.reference,
      amountMinor: r.amountMinor,
      paidOn: r.paidOn,
      sequence: r.sequence,
      reversedAt: r.reversedAt?.toISOString() ?? null,
      reversedBy: r.reversedBy ? String(r.reversedBy) : null,
      reversalReason: r.reversalReason ?? r.reason ?? null,
    })),
  };
}

const receiptResponse = z.object({ id: z.string(), invoice: z.record(z.string(), z.unknown()) });
async function recoverReceipt<T>(
  error: unknown,
  attempt: { replay(): Promise<T | undefined> },
): Promise<T> {
  if (
    error instanceof mongo.MongoError &&
    (error.hasErrorLabel('UnknownTransactionCommitResult') ||
      (error instanceof mongo.MongoServerError && error.code === 11000))
  ) {
    const saved = await attempt.replay();
    if (saved) return saved;
  }
  throw error;
}
export async function postReceipt(
  { actor, input, requestId }: Cmd<z.infer<typeof receiptPost>>,
  id: string,
  key: string | null,
) {
  const dept = financeDepartment(actor, 'finance.post');
  const current = await invoice(id);
  if (dept && dept !== String(current.departmentId)) throw new AppError('FORBIDDEN');
  const attempt = idempotentCreate(
    actor.user._id,
    `/api/v1/invoices/${id}/receipts`,
    key,
    input,
    receiptResponse,
  );
  const old = await attempt.replay();
  if (old) return old;
  try {
    return await withTransaction(async (session) => {
      await lockTerm(String(current.termId), session);
      await lockIdentity(actor, session);
      const replay = await attempt.replay(session);
      if (replay) return replay;
      const row = await invoice(id, session);
      if (dept && dept !== String(row.departmentId)) throw new AppError('FORBIDDEN');
      if (row.state !== 'ISSUED' || !row.issuedAt) throw new AppError('CONFLICT');
      const today = utcToCampus(new Date()).date;
      if (input.paidOn > today || input.paidOn < utcToCampus(row.issuedAt).date)
        throw new AppError('VALIDATION_FAILED', 'Payment date must be between issuance and today.');
      const paid = await netPaid(id, session);
      if (input.amountMinor > row.totalMinor - paid) throw new AppError('OVERPAYMENT');
      if (await db.receipts.exists({ reference: input.reference }).session(session))
        throw new AppError('DUPLICATE');
      const latest = await db.receipts
        .findOne({ invoiceId: row._id }, 'sequence')
        .sort({ sequence: -1 })
        .session(session)
        .lean();
      const receipt = await new db.receipts({
        invoiceId: row._id,
        ...input,
        postedBy: actor.user._id,
        sequence: (latest?.sequence ?? 0) + 1,
      }).save({ session });
      await audit(session, actor, requestId, 'receipts', receipt._id, 'finance.receipt.post', {
        invoiceId: id,
        reference: input.reference,
        amountMinor: input.amountMinor,
      });
      await new db.outbox({
        eventKey: `receipt-posted:${String(receipt._id)}`,
        kind: 'RECEIPT_POSTED',
        resourceId: receipt._id,
        recipientIds: [row.studentId],
        state: 'PENDING',
        attempts: 0,
        nextRunAt: new Date(),
      }).save({ session });
      return attempt.save(
        { id: String(receipt._id), invoice: await project(row, session) },
        requestId,
        session,
      );
    });
  } catch (error) {
    return recoverReceipt(error, attempt);
  }
}
export async function reverseReceipt(
  { actor, input, requestId }: Cmd<z.infer<typeof receiptReverse>>,
  id: string,
  key: string | null,
) {
  requireFinanceAdmin(actor);
  const attempt = idempotentCreate(
    actor.user._id,
    `/api/v1/receipts/${id}/reverse`,
    key,
    input,
    receiptResponse,
    200,
  );
  const old = await attempt.replay();
  if (old) return old;
  const existing = await db.receipts.findById(id).lean();
  if (!existing) throw new AppError('NOT_FOUND');
  const current = await invoice(String(existing.invoiceId));
  try {
    return await withTransaction(async (session) => {
      await lockTerm(String(current.termId), session);
      await lockIdentity(actor, session);
      const replay = await attempt.replay(session);
      if (replay) return replay;
      const receipt = await db.receipts.findById(id).session(session);
      if (!receipt) throw new AppError('NOT_FOUND');
      if (receipt.reversedAt) throw new AppError('CONFLICT');
      const row = await invoice(String(receipt.invoiceId), session);
      receipt.set({
        reversedAt: new Date(),
        reversedBy: actor.user._id,
        reversalReason: input.reason,
        version: receipt.version + 1,
      });
      await receipt.save({ session });
      await audit(session, actor, requestId, 'receipts', receipt._id, 'finance.receipt.reverse', {
        invoiceId: String(row._id),
        reason: input.reason,
      });
      await new db.outbox({
        eventKey: `receipt-reversed:${id}`,
        kind: 'RECEIPT_REVERSED',
        resourceId: receipt._id,
        recipientIds: [row.studentId],
        state: 'PENDING',
        attempts: 0,
        nextRunAt: new Date(),
      }).save({ session });
      return attempt.save({ id, invoice: await project(row, session) }, requestId, session);
    });
  } catch (error) {
    return recoverReceipt(error, attempt);
  }
}
