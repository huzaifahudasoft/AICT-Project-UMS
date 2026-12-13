'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Dialog } from '@/components/ui/dialog';
import { api, messageOf, single, type BrowserSession } from '@/lib/auth/client';
import { roleLabels } from '@/modules/auth/policy';
import { profile, selfEdit, type ProfileDto } from '@/modules/users/dto';

export function ProfileForm({
  user,
  auth,
  close,
}: {
  user: ProfileDto;
  auth: BrowserSession;
  close: () => void;
}) {
  const [version] = useState(user.version);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(selfEdit),
    defaultValues: { phone: user.phone, address: user.address },
  });
  const submit = handleSubmit(async (body) => {
    try {
      const { data } = await api('me', single(profile), { auth, method: 'PATCH', body, version });
      auth.cache?.setQueryData(['me', user.id], data);
      void auth.cache?.invalidateQueries({ queryKey: ['users'] });
      close();
    } catch (error) {
      setError('root', { message: messageOf(error) });
    }
  });
  return (
    <Dialog title="My profile" close={close} busy={isSubmitting}>
      <div className="mb-5 break-words">
        <p className="font-semibold">{user.fullName}</p>
        <p className="text-sm text-muted">
          {roleLabels[user.role]} · {user.rollOrEmpId}
        </p>
        <p className="mt-1 text-sm text-muted">{user.email}</p>
      </div>
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <label className="field">
          Phone
          <input
            className="control"
            autoComplete="tel"
            type="tel"
            maxLength={32}
            {...register('phone')}
            aria-invalid={!!errors.phone}
          />
        </label>
        {errors.phone && (
          <p className="mt-1 text-sm text-danger" role="alert">
            {errors.phone.message}
          </p>
        )}
        <label className="field mt-4">
          Address
          <textarea
            className="control"
            autoComplete="street-address"
            maxLength={300}
            rows={3}
            {...register('address')}
          />
        </label>
        {errors.root && (
          <p className="feedback mt-4" role="alert">
            {errors.root.message}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close} disabled={isSubmitting}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={isSubmitting}>
            Save changes
          </button>
        </div>
      </form>
    </Dialog>
  );
}
