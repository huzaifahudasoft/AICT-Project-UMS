import 'server-only';
import { type ClientSession, type InferSchemaType, type Types } from 'mongoose';
import { z } from 'zod';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { checkVersion } from '@/modules/catalog/policy';
import {
  announcementCreate,
  announcementSearch,
  announcementUpdate,
  notificationSearch,
} from './dto';
import { requireAuthor } from './policy';
import { announcement, db } from './repo';
import type { announcementSchema } from './schema';
type Announcement = InferSchemaType<typeof announcementSchema> & {
  _id: import('@/lib/db').DocumentId;
};
type Cmd<T> = { actor: Principal; input: T; requestId: string; version?: number | undefined };
function view(row: Announcement) {
  return {
    id: String(row._id),
    authorId: String(row.authorId),
    title: row.title,
    body: row.body,
    audience: row.audience,
    targetId: row.targetId ? String(row.targetId) : null,
    targetRole: row.targetRole ?? null,
    status: row.status,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
  };
}
async function visible(actor: Principal, row: Announcement) {
  if (actor.user.role === 'ADMIN') return true;
  if (row.status !== 'PUBLISHED' || (row.expiresAt && row.expiresAt <= new Date()))
    return (
      actor.user.role === 'TEACHER' &&
      row.status === 'DRAFT' &&
      row.authorId.equals(actor.user._id) &&
      !!row.targetId &&
      !!(await db.offerings.exists({ _id: row.targetId, teacherId: actor.user._id }))
    );
  if (row.audience === 'ALL') return true;
  if (row.audience === 'ROLE') return row.targetRole === actor.user.role;
  if (row.audience === 'DEPARTMENT')
    return !!row.targetId && !!actor.user.departmentId?.equals(row.targetId);
  if (row.audience === 'PROGRAM')
    return !!row.targetId && !!actor.user.programId?.equals(row.targetId);
  if (row.targetId) {
    if (actor.user.role === 'TEACHER')
      return !!(await db.offerings.exists({ _id: row.targetId, teacherId: actor.user._id }));
    if (actor.user.role === 'STUDENT')
      return !!(await db.enrollments.exists({
        offeringId: row.targetId,
        studentId: actor.user._id,
        status: 'ENROLLED',
      }));
  }
  return false;
}
async function validateTarget(
  actor: Principal,
  row: {
    audience: string;
    targetId?: string | Types.ObjectId | null | undefined;
    targetRole?: string | null | undefined;
  },
  session: ClientSession,
) {
  requireAuthor(actor);
  if (actor.user.role === 'TEACHER' && row.audience !== 'OFFERING') throw new AppError('FORBIDDEN');
  const id = row.targetId ? String(row.targetId) : null;
  if (row.audience === 'ALL' && (id || row.targetRole)) throw new AppError('VALIDATION_FAILED');
  if (row.audience === 'ROLE' && (!row.targetRole || id)) throw new AppError('VALIDATION_FAILED');
  if (['DEPARTMENT', 'PROGRAM', 'OFFERING'].includes(row.audience)) {
    if (!id || row.targetRole) throw new AppError('VALIDATION_FAILED');
    const exists =
      row.audience === 'DEPARTMENT'
        ? await db.departments.exists({ _id: id }).session(session)
        : row.audience === 'PROGRAM'
          ? await db.programs.exists({ _id: id }).session(session)
          : await db.offerings.exists({ _id: id }).session(session);
    if (!exists) throw new AppError('VALIDATION_FAILED', 'Select an existing target.');
    if (
      actor.user.role === 'TEACHER' &&
      !(await db.offerings.exists({ _id: id, teacherId: actor.user._id }).session(session))
    )
      throw new AppError('FORBIDDEN');
  }
}
async function audit(session: ClientSession, cmd: Cmd<unknown>, row: Announcement, action: string) {
  await new db.audit({
    actorId: cmd.actor.user._id,
    entity: 'announcements',
    entityId: row._id,
    requestId: cmd.requestId,
    action,
    sanitizedDiff: { audience: row.audience, status: row.status, version: row.version },
  }).save({ session });
}
function canManage(actor: Principal, row: Announcement) {
  requireAuthor(actor);
  if (actor.user.role === 'TEACHER' && !row.authorId.equals(actor.user._id))
    throw new AppError('FORBIDDEN');
}
function future(date?: Date | null) {
  if (date && date <= new Date())
    throw new AppError('VALIDATION_FAILED', 'Expiry must be in the future.');
}
export async function listAnnouncements(
  actor: Principal,
  input: z.infer<typeof announcementSearch>,
) {
  const rows = await db.announcements
    .find({})
    .sort({ publishedAt: -1, createdAt: -1, _id: 1 })
    .lean();
  const checks = await Promise.all(rows.map((row) => visible(actor, row)));
  const filtered = rows.filter((_, i) => checks[i]);
  return {
    data: filtered.slice((input.page - 1) * input.pageSize, input.page * input.pageSize).map(view),
    total: filtered.length,
  };
}
export async function getAnnouncement(actor: Principal, id: string) {
  const row = await announcement(id);
  if (!(await visible(actor, row))) throw new AppError('NOT_FOUND');
  return view(row);
}
export async function createAnnouncement(cmd: Cmd<z.infer<typeof announcementCreate>>) {
  requireAuthor(cmd.actor);
  return withTransaction(async (session) => {
    await lockIdentity(cmd.actor, session);
    await validateTarget(cmd.actor, cmd.input, session);
    const expiresAt = cmd.input.expiresAt ? new Date(cmd.input.expiresAt) : undefined;
    future(expiresAt);
    const row = await new db.announcements({
      ...cmd.input,
      targetId: cmd.input.targetId ?? undefined,
      targetRole: cmd.input.targetRole ?? undefined,
      expiresAt,
      authorId: cmd.actor.user._id,
      status: 'DRAFT',
    }).save({ session });
    await audit(session, cmd, row, 'announcement.create');
    return view(row);
  });
}
export async function updateAnnouncement(cmd: Cmd<z.infer<typeof announcementUpdate>>, id: string) {
  requireAuthor(cmd.actor);
  return withTransaction(async (session) => {
    await lockIdentity(cmd.actor, session);
    const row = await announcement(id, session);
    canManage(cmd.actor, row);
    if (row.status !== 'DRAFT') throw new AppError('CONFLICT');
    if (
      cmd.version !== undefined &&
      cmd.input.version !== undefined &&
      cmd.version !== cmd.input.version
    )
      throw new AppError('VALIDATION_FAILED');
    checkVersion(row.version, cmd.version ?? cmd.input.version);
    const next = {
      audience: cmd.input.audience ?? row.audience,
      targetId: cmd.input.targetId === undefined ? row.targetId : cmd.input.targetId,
      targetRole: cmd.input.targetRole === undefined ? row.targetRole : cmd.input.targetRole,
    };
    await validateTarget(cmd.actor, next, session);
    const expiresAt =
      cmd.input.expiresAt === undefined
        ? row.expiresAt
        : cmd.input.expiresAt
          ? new Date(cmd.input.expiresAt)
          : undefined;
    future(expiresAt);
    row.set({
      title: cmd.input.title ?? row.title,
      body: cmd.input.body ?? row.body,
      audience: next.audience,
      targetId: next.targetId ?? undefined,
      targetRole: next.targetRole ?? undefined,
      expiresAt,
      version: row.version + 1,
    });
    await row.save({ session });
    await audit(session, cmd, row, 'announcement.update');
    return view(row);
  });
}
async function recipients(row: Announcement, session: ClientSession) {
  if (row.audience === 'OFFERING') {
    if (!row.targetId) throw new AppError('VALIDATION_FAILED');
    const offering = await db.offerings.findById(row.targetId).session(session).lean();
    if (!offering) throw new AppError('VALIDATION_FAILED');
    const roster = await db.enrollments
      .find({ offeringId: row.targetId, status: 'ENROLLED' }, 'studentId')
      .session(session)
      .lean();
    const users = await db.users
      .find(
        { _id: { $in: [offering.teacherId, ...roster.map((e) => e.studentId)] }, status: 'ACTIVE' },
        '_id',
      )
      .session(session)
      .lean();
    return users.map((u) => u._id);
  }
  const where =
    row.audience === 'ROLE' && row.targetRole
      ? { role: row.targetRole }
      : row.audience === 'DEPARTMENT' && row.targetId
        ? { departmentId: row.targetId }
        : row.audience === 'PROGRAM' && row.targetId
          ? { programId: row.targetId }
          : {};
  return (
    await db.users
      .find({ ...where, status: 'ACTIVE' }, '_id')
      .session(session)
      .lean()
  ).map((u) => u._id);
}
export async function publishAnnouncement(cmd: Cmd<unknown>, id: string) {
  requireAuthor(cmd.actor);
  return withTransaction(async (session) => {
    await lockIdentity(cmd.actor, session);
    const row = await announcement(id, session);
    canManage(cmd.actor, row);
    await validateTarget(cmd.actor, row, session);
    if (row.status !== 'DRAFT') throw new AppError('CONFLICT');
    future(row.expiresAt);
    const now = new Date();
    row.set({ status: 'PUBLISHED', publishedAt: now, version: row.version + 1 });
    await row.save({ session });
    await audit(session, cmd, row, 'announcement.publish');
    await new db.outbox({
      eventKey: `announcement-published:${id}`,
      kind: 'ANNOUNCEMENT_PUBLISHED',
      resourceId: row._id,
      recipientIds: await recipients(row, session),
      state: 'PENDING',
      attempts: 0,
      nextRunAt: now,
    }).save({ session });
    return view(row);
  });
}
export async function archiveAnnouncement(cmd: Cmd<unknown>, id: string) {
  requireAuthor(cmd.actor);
  return withTransaction(async (session) => {
    await lockIdentity(cmd.actor, session);
    const row = await announcement(id, session);
    canManage(cmd.actor, row);
    await validateTarget(cmd.actor, row, session);
    if (row.status === 'WITHDRAWN') throw new AppError('CONFLICT');
    row.set({ status: 'WITHDRAWN', version: row.version + 1 });
    await row.save({ session });
    await audit(session, cmd, row, 'announcement.withdraw');
    return view(row);
  });
}
export async function listMyNotifications(
  actor: Principal,
  input: z.infer<typeof notificationSearch>,
) {
  const base = { userId: actor.user._id };
  const filter = { ...base, ...(input.unreadOnly && { readAt: null }) };
  const [rows, total, unreadCount] = await Promise.all([
    db.notifications
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .lean(),
    db.notifications.countDocuments(filter),
    db.notifications.countDocuments({ ...base, readAt: null }),
  ]);
  return {
    data: rows.map((r) => ({
      id: String(r._id),
      kind: r.kind,
      title: r.title,
      createdAt: r.createdAt.toISOString(),
      readAt: r.readAt?.toISOString() ?? null,
    })),
    total,
    unreadCount,
  };
}
export async function markNotificationRead(actor: Principal, id: string) {
  const row =
    (await db.notifications
      .findOneAndUpdate(
        { _id: id, userId: actor.user._id, readAt: null },
        { $set: { readAt: new Date() } },
        { returnDocument: 'after' },
      )
      .lean()) ?? (await db.notifications.findOne({ _id: id, userId: actor.user._id }).lean());
  if (!row) throw new AppError('NOT_FOUND');
  return { id, readAt: row.readAt?.toISOString() ?? null };
}
export async function markAllNotificationsRead(actor: Principal) {
  const result = await db.notifications.updateMany(
    { userId: actor.user._id, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return { updatedCount: result.modifiedCount, unreadCount: 0 };
}
