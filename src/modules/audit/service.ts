import 'server-only';
import { z } from 'zod';
import { campusToUtc, parseCampusDate } from '@/lib/time/server';
import type { Principal } from '@/modules/auth/service';
import { auditSearch } from './dto';
import { redactSensitive, requireAudit } from './policy';
import { db } from './repo';
export async function listAuditLogs(actor: Principal, input: z.infer<typeof auditSearch>) {
  requireAudit(actor);
  const from = input.from ? campusToUtc(input.from, 0) : undefined;
  const to = input.to
    ? campusToUtc(parseCampusDate(input.to).add({ days: 1 }).toString(), 0)
    : undefined;
  const filter = {
    ...(input.actorId && { actorId: input.actorId }),
    ...(input.action && { action: input.action }),
    ...(input.entityType && { entity: input.entityType }),
    ...(input.entityId && { entityId: input.entityId }),
    ...(from || to
      ? { createdAt: { ...(from && { $gte: from.getTime() }), ...(to && { $lt: to.getTime() }) } }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.audit
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .lean(),
    db.audit.countDocuments(filter),
  ]);
  return {
    data: rows.map((row) => ({
      id: String(row._id),
      actorId: row.actorId ? String(row.actorId) : null,
      action: row.action,
      entityType: row.entity,
      entityId: String(row.entityId),
      requestId: row.requestId,
      reason: row.reason ?? null,
      sanitizedDiff: redactSensitive(row.sanitizedDiff),
      createdAt: row.createdAt.toISOString(),
    })),
    total,
  };
}
