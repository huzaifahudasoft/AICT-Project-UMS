import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { settingsPatch } from '@/modules/catalog/dto';
import { editSettings, getSettings } from '@/modules/catalog/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', empty, async ({ requestId }) =>
  okSingle(await getSettings(), requestId),
);
export const PATCH = guard('admin', settingsPatch, async ({ actor, input, version, requestId }) =>
  okSingle(await editSettings(actor, input, version, requestId), requestId),
);
