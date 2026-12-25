import 'server-only';
import type { ClientSession, InferSchemaType } from 'mongoose';
import type { DocumentId } from '@/lib/db';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { utcToCampus } from '@/lib/time';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { checkVersion } from '@/modules/catalog/policy';
import { invalid } from '@/modules/terms/policy';
import { editableTerm, getOffering, lockTerm, offeringTerm } from '@/modules/terms/repo';
import {
  slotCreate,
  type CalendarEntry,
  type CalendarSearch,
  type SlotCreate,
  type SlotDto,
  type SlotEdit,
} from './dto';
import {
  authorDepartment,
  calendarScope,
  checkCollisions,
  conflict,
  hasFutureClass,
  occurrences,
  requirePublisher,
  termDates,
} from './policy';
import * as repo from './repo';
import type { slotSchema } from './schema';

type Row = InferSchemaType<typeof slotSchema> & { _id: DocumentId };
type Slot = Awaited<ReturnType<typeof repo.getSlot>>;
type Command<T = unknown> = {
  actor: Principal;
  input: T;
  requestId: string;
  version: number | undefined;
};
type Context = {
  session: ClientSession;
  term: Awaited<ReturnType<typeof editableTerm>>;
  offering: Awaited<ReturnType<typeof getOffering>>;
  actorId: DocumentId;
  requestId: string;
};

function proposal(row: Row, patch: SlotEdit = {}) {
  const { kind, weekday, date, startMin, endMin, effectiveFrom, effectiveTo } = row;
  const pattern = kind === 'CLASS' ? { weekday, effectiveFrom, effectiveTo } : { date };
  const samePattern = !patch.kind || (patch.kind === 'CLASS') === (kind === 'CLASS');
  return slotCreate.parse({
    offeringId: String(row.offeringId),
    roomId: String(row.roomId),
    kind,
    startMin,
    endMin,
    ...(samePattern && pattern),
    ...patch,
  });
}

function slotDto(row: Row, teacherId: DocumentId): SlotDto {
  return {
    ...proposal(row),
    id: String(row._id),
    termId: String(row.termId),
    teacherId: String(teacherId),
    ...(row.replacesId && { replacesId: String(row.replacesId) }),
    status: row.status,
    version: row.version,
  };
}

export async function listCalendar(actor: Principal, query: CalendarSearch) {
  const scope = calendarScope(actor, query);
  if (!scope.statuses.length) return { data: [], total: 0 };
  const { rows, sections } = await repo.calendar(query, scope);
  const entries = rows.flatMap((row) => {
    const section = sections.get(String(row.offeringId));
    if (!section?.termId.equals(row.termId)) return [];
    const dates = occurrences(row, query.from, query.to);
    return dates.length ? [{ ...slotDto(row, section.teacherId), occurrences: dates }] : [];
  });
  const { sort, page, pageSize } = query;
  const direction = sort.startsWith('-') ? -1 : 1;
  const field = sort.replace(/^-/, '');
  function key(s: CalendarEntry) {
    if (field === 'kind' || field === 'status') return s[field];
    return field === 'startMin' ? '' : (s.occurrences[0] ?? '');
  }
  entries.sort(
    (a, b) =>
      direction *
      (key(a).localeCompare(key(b)) || a.startMin - b.startMin || a.id.localeCompare(b.id)),
  );
  const start = (page - 1) * pageSize;
  const data = entries.slice(start, start + pageSize);
  const total = entries.length;
  if (!query.include || !data.length) return { data, total };
  const visible = data.map((row) => {
    const section = sections.get(row.offeringId);
    if (!section) throw new AppError('INTERNAL_ERROR');
    return { row, section };
  });
  const { courses, rooms, teachers } = await repo.labels(
    visible.map(({ section }) => section.courseId),
    data.map((row) => row.roomId),
    visible.map(({ section }) => section.teacherId),
  );
  return {
    total,
    data: visible.map(({ row, section }) => {
      const course = courses.get(String(section.courseId));
      return {
        ...row,
        section: section.section,
        courseCode: course?.code ?? 'Unknown course',
        courseTitle: course?.title ?? 'Course unavailable',
        roomCode: rooms.get(row.roomId) ?? 'Room unavailable',
        teacherName: teachers.get(String(section.teacherId)) ?? 'Teacher unavailable',
      };
    }),
  };
}

async function coordinate(
  cmd: Command,
  termId: string,
  run: (session: ClientSession) => Promise<SlotDto>,
) {
  return withTransaction(async (session) => {
    await lockTerm(termId, session);
    await lockIdentity(cmd.actor, session);
    const department = authorDepartment(cmd.actor);
    if (department && !(await repo.granted(cmd.actor.user._id, department, session)))
      throw new AppError('FORBIDDEN');
    return run(session);
  });
}

async function context(
  cmd: Command,
  termId: string,
  offeringId: string,
  session: ClientSession,
): Promise<Context> {
  const offering = await getOffering(offeringId, termId, session);
  const { actor, requestId } = cmd;
  if (actor.user.role === 'STAFF' && !offering.departmentId.equals(actor.departmentId))
    throw new AppError('FORBIDDEN');
  const term = await editableTerm(termId, session);
  if (offering.status === 'ARCHIVED') throw new AppError('CONFLICT', 'This offering is archived.');
  return { session, term, offering, actorId: actor.user._id, requestId };
}

async function validate(
  { session, term, offering }: Context,
  slot: SlotCreate,
  exclude?: DocumentId,
) {
  const dates = termDates(slot, term);
  if (!(await repo.roomFits(slot.roomId, offering.capacity, session)))
    conflict(slot, 'ROOM_CAPACITY', dates[0] ?? slot.effectiveFrom);
  const resources = await repo.inventory(offering, slot, session, exclude);
  checkCollisions(slot, dates, resources);
  return resources.students;
}

async function save(ctx: Context, row: Slot, action: string, recipients?: DocumentId[]) {
  const { session, offering, actorId, requestId } = ctx;
  if (!row.isNew) row.version++;
  await row.save({ session });
  const data = slotDto(row, offering.teacherId);
  await repo.audit(session, actorId, requestId, action, data);
  if (recipients) await repo.enqueue(session, data, offering.teacherId, recipients);
  return data;
}

export async function createDraftSlot(cmd: Command<SlotCreate>) {
  authorDepartment(cmd.actor);
  const { input } = cmd;
  const termId = await offeringTerm(input.offeringId);
  return coordinate(cmd, termId, async (session) => {
    const ctx = await context(cmd, termId, input.offeringId, session);
    await validate(ctx, input);
    return save(ctx, repo.newSlot(input, ctx.offering.termId, ctx.actorId), 'create');
  });
}

async function change(
  cmd: Command,
  id: string,
  action: 'update' | 'publish' | 'replace' | 'cancel',
  apply: (ctx: Context, row: Slot) => Promise<SlotDto>,
) {
  if (action === 'update') authorDepartment(cmd.actor);
  else requirePublisher(cmd.actor);
  const termId = await repo.slotTerm(id);
  return coordinate(cmd, termId, async (session) => {
    const row = await repo.getSlot(id, termId, session);
    const ctx = await context(cmd, termId, String(row.offeringId), session);
    if (action === 'replace' || cmd.version !== undefined) checkVersion(row.version, cmd.version);
    const required = action === 'update' || action === 'publish' ? 'DRAFT' : 'PUBLISHED';
    if (row.status !== required) throw new AppError('CONFLICT', `The slot must be ${required}.`);
    return apply(ctx, row);
  });
}

export function updateDraftSlot(cmd: Command<SlotEdit>, id: string) {
  return change(cmd, id, 'update', async (ctx, row) => {
    const input = proposal(row, cmd.input);
    if (!row.offeringId.equals(input.offeringId))
      ctx = await context(cmd, String(row.termId), input.offeringId, ctx.session);
    await validate(ctx, input);
    row.set({ date: undefined, weekday: undefined, ...input });
    return save(ctx, row, 'update');
  });
}

export function publishSlot(cmd: Command, id: string) {
  return change(cmd, id, 'publish', async (ctx, row) => {
    const recipients = await validate(ctx, proposal(row));
    row.status = 'PUBLISHED';
    return save(ctx, row, 'publish', recipients);
  });
}

async function keepTeaching({ term, offering, session }: Context, row: Slot, next?: SlotCreate) {
  if (offering.status !== 'PUBLISHED' || row.kind !== 'CLASS') return;
  const now = utcToCampus(new Date(), term.timezone);
  if (!hasFutureClass(row, now) || (next && hasFutureClass(next, now))) return;
  const others = await repo.otherClasses(offering, row._id, session);
  if (!others.some((s) => hasFutureClass(s, now)))
    throw new AppError('CONFLICT', 'Publish a replacement before removing the last future class.');
}

export function replaceSlot(cmd: Command<SlotEdit>, id: string) {
  return change(cmd, id, 'replace', async (ctx, row) => {
    const input = proposal(row, cmd.input);
    if (!row.offeringId.equals(input.offeringId)) invalid('offeringId', 'Keep the same offering.');
    const recipients = await validate(ctx, input, row._id);
    if (await repo.savedAttendance(row._id, input.effectiveFrom, ctx.session))
      throw new AppError(
        'CONFLICT',
        'Start the revision after the last meeting with saved attendance.',
      );
    await keepTeaching(ctx, row, input);
    row.status = 'SUPERSEDED';
    row.version++;
    await row.save({ session: ctx.session });
    const next = repo.newSlot(input, ctx.offering.termId, ctx.actorId, row._id);
    return save(ctx, next, 'replace', recipients);
  });
}

export function cancelSlot(cmd: Command, id: string) {
  return change(cmd, id, 'cancel', async (ctx, row) => {
    await keepTeaching(ctx, row);
    const recipients = await repo.roster(ctx.offering, ctx.session);
    row.status = 'CANCELLED';
    return save(ctx, row, 'cancel', recipients);
  });
}
