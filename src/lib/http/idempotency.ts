import 'server-only';
import { createHash } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import type { DocumentId } from '@/lib/db';
import { models } from '@/lib/db/modelRegistry';
import { AppError } from './errors';

export function idempotentCreate<T extends { id: string }>(
  actorId: DocumentId,
  route: string,
  key: string | null,
  normalizedBody: object,
  schema: z.ZodType<T>,
  responseCode: 200 | 201 = 201,
) {
  if (!key) throw new AppError('PRECONDITION_REQUIRED', 'Supply an Idempotency-Key.');
  const scope = { actorId, route, key: z.uuid().toLowerCase().parse(key) };
  const bodyHash = createHash('sha256').update(JSON.stringify(normalizedBody)).digest('hex');
  const response = z.strictObject({
    data: schema,
    meta: z.strictObject({ requestId: z.string() }),
  });
  return {
    async replay(session: ClientSession | null = null) {
      const saved = await models.idempotency.findOne(scope).session(session).lean();
      if (!saved) return;
      if (saved.bodyHash !== bodyHash) throw new AppError('IDEMPOTENCY_KEY_REUSED');
      return response.parse(saved.safeResponse);
    },
    async save(data: T, requestId: string, session: ClientSession) {
      const safeResponse = response.parse({ data, meta: { requestId } });
      await new models.idempotency({
        ...scope,
        bodyHash,
        resultId: data.id,
        responseCode,
        safeResponse,
        expiresAt: new Date(Date.now() + 86_400_000),
      }).save({ session });
      return safeResponse;
    },
  };
}
