import { z } from 'zod';

export const healthEnvelope = z.strictObject({
  data: z.strictObject({ status: z.literal('ok'), service: z.literal('campus-atlas') }),
  meta: z.strictObject({ requestId: z.string().min(1).max(64) }),
});

export type HealthEnvelope = z.infer<typeof healthEnvelope>;
