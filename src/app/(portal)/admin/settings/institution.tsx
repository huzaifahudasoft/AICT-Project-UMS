'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Landmark, Save } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { useAccount } from '@/components/portal/shell';
import { ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { api, messageOf, RequestError, single } from '@/lib/auth/client';
import { settings, settingsInput, type Settings } from '@/modules/catalog/dto';
import { Field, Saved, useUnsaved } from '../catalog-ui';

const form = settingsInput.extend({
  serviceCategories: z
    .string()
    .transform((input) =>
      input
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean),
    )
    .refine(
      (items) => settingsInput.shape.serviceCategories.safeParse(items).success,
      'Enter at least one plain-text category, one per line.',
    ),
});
const defaults = ({ branding, accentColor, timezone, contact, serviceCategories }: Settings) => ({
  branding: branding === 'Campus Atlas' ? 'UMS' : branding,
  accentColor: accentColor ?? '#1D4ED8',
  timezone,
  contact,
  serviceCategories: serviceCategories.join('\n'),
});
const response = single(settings);

export function Institution() {
  const { user, auth } = useAccount();
  const query = useQuery({
    queryKey: ['settings', user.id],
    queryFn: async ({ signal }) => (await api('settings', response, { auth, signal })).data,
  });
  return (
    <section className="panel col-span-full wide:col-span-6">
      <div className="section-head">
        <h2 className="subheading flex items-center gap-2">
          <Landmark className="text-action" size={19} />
          Institution settings
        </h2>
      </div>
      {query.error ? (
        <ErrorState
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : query.data ? (
        <Editor initial={query.data} />
      ) : (
        <LoadingSkeleton list />
      )}
    </section>
  );
}

function Editor({ initial }: { initial: Settings }) {
  const { auth, user } = useAccount();
  const router = useRouter();
  const cache = useQueryClient();
  const [version, setVersion] = useState(initial.version);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    control,
    formState: { errors, isSubmitting, isDirty, dirtyFields },
  } = useForm({
    resolver: zodResolver(form),
    defaultValues: defaults(initial),
  });
  const accentColor = useWatch({ control, name: 'accentColor' });
  useUnsaved(isDirty);
  const stale = version !== initial.version;
  const submit = handleSubmit(async (values) => {
    try {
      const body = Object.fromEntries(
        Object.entries(values).filter(([key]) => Object.hasOwn(dirtyFields, key)),
      );
      const { data } = await api('settings', response, { auth, body, method: 'PATCH', version });
      cache.setQueryData(['settings', user.id], data);
      setVersion(data.version);
      reset(defaults(data));
      setSaved(true);
      router.refresh();
    } catch (error) {
      if (error instanceof RequestError && error.status === 412)
        void cache.invalidateQueries({ queryKey: ['settings', user.id] });
      setError('root', { message: messageOf(error) });
    }
  });
  return (
    <form
      noValidate
      method="post"
      onSubmit={(e) => {
        void submit(e);
      }}
    >
      <div className="grid gap-4 p-5">
        <Field label="Institution name" error={errors.branding?.message}>
          <input
            className="control"
            required
            aria-invalid={!!errors.branding}
            {...register('branding')}
          />
        </Field>
        <p className="text-sm text-muted">
          Branding changes apply only to newly issued invoices and vouchers. Previously issued
          vouchers retain their original snapshot.
        </p>
        <Field label="Accent color" error={errors.accentColor?.message}>
          <span className="flex items-center gap-3">
            <input
              className="control"
              placeholder="#1D4ED8"
              aria-invalid={!!errors.accentColor}
              {...register('accentColor')}
            />
            <span
              aria-hidden="true"
              className="h-9 w-9 shrink-0 rounded border border-line"
              style={{
                backgroundColor: /^#[0-9a-fA-F]{6}$/.test(accentColor ?? '')
                  ? accentColor
                  : 'transparent',
              }}
            />
          </span>
        </Field>
        <Field label="Time zone" error={errors.timezone?.message}>
          <input
            className="control"
            required
            list="campus-zones"
            aria-invalid={!!errors.timezone}
            {...register('timezone')}
          />
          <datalist id="campus-zones">
            {['UTC', ...Intl.supportedValuesOf('timeZone')].map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
        </Field>
        <Field label="Service categories" error={errors.serviceCategories?.message}>
          <textarea
            className="control resize-y"
            rows={3}
            required
            aria-describedby="category-help"
            aria-invalid={!!errors.serviceCategories}
            {...register('serviceCategories')}
          />
          <span id="category-help" className="text-xs font-normal text-muted">
            Enter one category per line.
          </span>
        </Field>
        <fieldset className="grid min-w-0 gap-4 border-t border-line pt-3 md:grid-cols-2">
          <legend className="pr-3 font-semibold">Contact</legend>
          <Field label="Email" error={errors.contact?.email?.message}>
            <input
              className="control"
              type="email"
              aria-invalid={!!errors.contact?.email}
              {...register('contact.email')}
            />
          </Field>
          <Field label="Phone" error={errors.contact?.phone?.message}>
            <input
              className="control"
              type="tel"
              aria-invalid={!!errors.contact?.phone}
              {...register('contact.phone')}
            />
          </Field>
          <div className="md:col-span-2">
            <Field label="Address" error={errors.contact?.address?.message}>
              <input
                className="control"
                aria-invalid={!!errors.contact?.address}
                {...register('contact.address')}
              />
            </Field>
          </div>
        </fieldset>
        {stale ? (
          <p className="feedback" role="alert">
            Settings have changed. Reload the latest values before editing.
          </p>
        ) : (
          errors.root && (
            <p className="feedback" role="alert">
              {errors.root.message}
            </p>
          )
        )}
        {saved && !isDirty && !stale && <Saved message="Institution settings saved." />}
      </div>
      <div className="flex flex-wrap justify-end gap-3 border-t border-line px-5 py-4 print:hidden">
        {(isDirty || stale) && (
          <button
            type="button"
            className="secondary"
            disabled={isSubmitting}
            onClick={() => {
              if (isDirty && !window.confirm('Discard unsaved changes?')) return;
              setVersion(initial.version);
              setSaved(false);
              reset(defaults(initial));
            }}
          >
            {stale ? 'Reload saved settings' : 'Discard changes'}
          </button>
        )}
        <button
          className="primary disabled:cursor-default"
          type="submit"
          disabled={!isDirty || isSubmitting || stale}
        >
          <Save size={17} />
          {isSubmitting ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
