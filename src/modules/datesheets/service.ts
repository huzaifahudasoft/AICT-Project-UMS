import 'server-only';
import { createHash } from 'node:crypto';
import { Binary, ObjectId } from 'mongodb';
import { respond } from '@/lib/auth/guard';
import { cookieToken, requireCsrf } from '@/lib/auth/session';
import { assertDbReady } from '@/lib/db/connection';
import { datesheetCollectionName, models } from '@/lib/db/modelRegistry';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { lockIdentity } from '@/modules/auth/repo';
import { resolveSession } from '@/modules/auth/service';

export { respond };
const limit = 8 * 1024 * 1024;
const maxMultipart = limit + 65536;
type Mime = 'application/pdf' | 'image/png' | 'image/jpeg';
type Stored = {
  _id: ObjectId;
  termId: ObjectId;
  filename: string;
  contentType: Mime;
  sizeBytes: number;
  uploadedBy: ObjectId;
  uploadedAt: Date;
  checksum: string;
  data: Binary;
};
export async function identity(request: Request, write = false) {
  const actor = await resolveSession(cookieToken(request.headers));
  if (!actor) throw new AppError('UNAUTHENTICATED');
  if (write) requireCsrf(request.headers, actor.tokenHash);
  if (actor.user.mustChangePassword || (write && actor.user.role !== 'ADMIN'))
    throw new AppError('FORBIDDEN');
  return actor;
}
export function termId(value: string) {
  if (!/^[a-f\d]{24}$/i.test(value)) throw new AppError('VALIDATION_FAILED');
  return new ObjectId(value);
}
function metadata(row: Omit<Stored, 'data'>) {
  return {
    termId: String(row.termId),
    filename: row.filename,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    uploadedBy: String(row.uploadedBy),
    uploadedAt: row.uploadedAt.toISOString(),
    checksum: row.checksum,
  };
}
export async function listSheets(id?: string) {
  const db = await assertDbReady();
  const rows = await db
    .collection<Stored>(datesheetCollectionName)
    .find(id ? { termId: termId(id) } : {}, { projection: { data: 0 } })
    .sort({ uploadedAt: -1 })
    .toArray();
  return rows.map(metadata);
}
export async function download(id: string) {
  const db = await assertDbReady();
  const row = await db.collection<Stored>(datesheetCollectionName).findOne({ termId: termId(id) });
  if (!row) throw new AppError('NOT_FOUND');
  return new Response(new Uint8Array(row.data.buffer), {
    headers: {
      'Content-Type': row.contentType,
      'Content-Disposition': `attachment; filename="${row.filename}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
function valid(type: string, bytes: Uint8Array) {
  if (type === 'application/pdf')
    return Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from('%PDF-'));
  if (type === 'image/png')
    return [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  return type === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
}
async function uploaded(request: Request) {
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data;\s*boundary=/i.test(contentType))
    throw new AppError('VALIDATION_FAILED', 'Select a PDF, PNG or JPEG file.');
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > maxMultipart))
    throw new AppError('VALIDATION_FAILED', 'File must be at most 8 MB.');
  if (!request.body) throw new AppError('VALIDATION_FAILED');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxMultipart) {
        await reader.cancel();
        throw new AppError('VALIDATION_FAILED', 'File must be at most 8 MB.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let form: FormData;
  try {
    form = await new Request('http://localhost/', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: Buffer.concat(chunks, size),
    }).formData();
  } catch {
    throw new AppError('VALIDATION_FAILED', 'Invalid upload.');
  }
  const values = form.getAll('file');
  const file = values[0];
  if (
    values.length !== 1 ||
    [...form.keys()].some((key) => key !== 'file') ||
    !(file instanceof File) ||
    file.size < 1 ||
    file.size > limit ||
    !['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)
  )
    throw new AppError('VALIDATION_FAILED', 'Choose a PDF, PNG or JPEG file up to 8 MB.');
  const data = Buffer.from(await file.arrayBuffer());
  if (!valid(file.type, data))
    throw new AppError('VALIDATION_FAILED', 'File content does not match its type.');
  const filename =
    file.name
      .replace(/[^A-Za-z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'datesheet';
  return {
    filename,
    contentType: file.type as Mime,
    sizeBytes: data.length,
    checksum: createHash('sha256').update(data).digest('hex'),
    data: new Binary(data),
  };
}
export async function putSheet(request: Request, id: string, requestId: string) {
  const actor = await identity(request, true);
  const term = termId(id);
  const file = await uploaded(request);
  const db = await assertDbReady();
  const now = new Date();
  await withTransaction(async (session) => {
    await lockIdentity(actor, session);
    if (!(await db.collection('terms').findOne({ _id: term }, { session, projection: { _id: 1 } })))
      throw new AppError('NOT_FOUND');
    await db
      .collection<Stored>(datesheetCollectionName)
      .updateOne(
        { termId: term },
        { $set: { ...file, uploadedBy: new ObjectId(String(actor.user._id)), uploadedAt: now } },
        { upsert: true, session },
      );
    await new models.audit({
      actorId: actor.user._id,
      action: 'datesheet.upload',
      entity: 'datesheets',
      entityId: term,
      requestId,
      sanitizedDiff: {
        contentType: file.contentType,
        sizeBytes: file.sizeBytes,
        checksum: file.checksum,
      },
    }).save({ session });
  });
  return {
    termId: String(term),
    filename: file.filename,
    contentType: file.contentType,
    sizeBytes: file.sizeBytes,
    uploadedBy: String(actor.user._id),
    uploadedAt: now.toISOString(),
    checksum: file.checksum,
  };
}
export async function deleteSheet(request: Request, id: string, requestId: string) {
  const actor = await identity(request, true);
  const term = termId(id);
  const db = await assertDbReady();
  await withTransaction(async (session) => {
    await lockIdentity(actor, session);
    const deleted = await db
      .collection<Stored>(datesheetCollectionName)
      .deleteOne({ termId: term }, { session });
    if (!deleted.deletedCount) throw new AppError('NOT_FOUND');
    await new models.audit({
      actorId: actor.user._id,
      action: 'datesheet.delete',
      entity: 'datesheets',
      entityId: term,
      requestId,
      sanitizedDiff: {},
    }).save({ session });
  });
}
