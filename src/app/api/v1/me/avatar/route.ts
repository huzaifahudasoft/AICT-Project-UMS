import { Binary, ObjectId } from 'mongodb';
import { respond } from '@/lib/auth/guard';
import { cookieToken, requireCsrf } from '@/lib/auth/session';
import { assertDbReady } from '@/lib/db/connection';
import { avatarCollectionName } from '@/lib/db/modelRegistry';
import { okSingle } from '@/lib/http/envelope';
import { AppError } from '@/lib/http/errors';
import { resolveSession } from '@/modules/auth/service';

export const runtime = 'nodejs';
const limit = 2 * 1024 * 1024;
type ContentType = 'image/png' | 'image/jpeg' | 'image/webp';
type Avatar = { _id: ObjectId; contentType: ContentType; data: Binary; updatedAt: Date };

async function owner(request: Request, write = false) {
  const identity = await resolveSession(cookieToken(request.headers));
  if (!identity) throw new AppError('UNAUTHENTICATED');
  if (write) requireCsrf(request.headers, identity.tokenHash);
  if (identity.user.mustChangePassword || identity.user.role !== 'STUDENT')
    throw new AppError('FORBIDDEN');
  return identity.user._id;
}

function valid(type: string, data: Uint8Array) {
  if (type === 'image/png') return [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => data[i] === v);
  if (type === 'image/jpeg') return data[0] === 255 && data[1] === 216 && data[2] === 255;
  if (type === 'image/webp')
    return (
      Buffer.from(data.subarray(0, 4)).toString('ascii') === 'RIFF' &&
      Buffer.from(data.subarray(8, 12)).toString('ascii') === 'WEBP'
    );
  return false;
}

async function readImage(request: Request) {
  const type = request.headers.get('content-type') ?? '';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(type))
    throw new AppError('VALIDATION_FAILED', 'Choose a PNG, JPEG or WebP image.');
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > limit))
    throw new AppError('VALIDATION_FAILED', 'Image must be at most 2 MB.');
  if (!request.body) throw new AppError('VALIDATION_FAILED');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new AppError('VALIDATION_FAILED', 'Image must be at most 2 MB.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = Buffer.concat(chunks, size);
  if (!valid(type, data))
    throw new AppError('VALIDATION_FAILED', 'Image content does not match its type.');
  return { contentType: type as ContentType, data };
}

export function GET(request: Request) {
  return respond(request, async () => {
    const id = await owner(request);
    const db = await assertDbReady();
    const avatar = await db.collection<Avatar>(avatarCollectionName).findOne({ _id: id });
    if (!avatar)
      return new Response(null, {
        status: 204,
        headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
      });
    return new Response(new Uint8Array(avatar.data.buffer), {
      headers: {
        'Content-Type': avatar.contentType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline',
      },
    });
  });
}

export function PUT(request: Request) {
  return respond(request, async (requestId) => {
    const id = await owner(request, true);
    const image = await readImage(request);
    const db = await assertDbReady();
    await db.collection<Avatar>(avatarCollectionName).updateOne(
      { _id: id },
      {
        $set: {
          contentType: image.contentType,
          data: new Binary(image.data),
          updatedAt: new Date(),
        },
      },
      { upsert: true },
    );
    return okSingle({ saved: true }, requestId);
  });
}

export function DELETE(request: Request) {
  return respond(request, async (requestId) => {
    const id = await owner(request, true);
    const db = await assertDbReady();
    await db.collection<Avatar>(avatarCollectionName).deleteOne({ _id: id });
    return okSingle({ deleted: true }, requestId);
  });
}
