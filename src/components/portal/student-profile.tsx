'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useAccount } from './shell';

export function StudentProfile({ editing = false }: { editing?: boolean }) {
  const { user, info, auth } = useAccount();
  const cache = useQueryClient();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const avatar = useQuery({
    queryKey: ['avatar', user.id],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/me/avatar', { signal, cache: 'no-store' });
      if (response.status === 204) return null;
      if (!response.ok) throw new Error('Unable to load profile picture.');
      return response.blob();
    },
  });
  const url = useMemo(() => (avatar.data ? URL.createObjectURL(avatar.data) : null), [avatar.data]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  const initials = user.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  async function update(file?: File) {
    setMessage('');
    if (
      file &&
      (file.size > 2 * 1024 * 1024 ||
        !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    ) {
      setMessage('Choose a PNG, JPEG or WebP image up to 2 MB.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/v1/me/avatar', {
        method: file ? 'PUT' : 'DELETE',
        headers: { 'X-CSRF-Token': auth.csrfToken, ...(file ? { 'Content-Type': file.type } : {}) },
        ...(file ? { body: file } : {}),
      });
      if (!response.ok) throw new Error('Unable to save picture. Check the image and try again.');
      await cache.invalidateQueries({ queryKey: ['avatar', user.id] });
      setMessage(file ? 'Profile picture updated.' : 'Profile picture removed.');
    } catch {
      setMessage('Unable to save picture. Check the image and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel col-span-full p-6 sm:p-8" aria-label="Student profile summary">
      <div className="flex flex-wrap items-center gap-5">
        <div
          className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full bg-action/10 text-xl font-bold text-action"
          aria-label={url ? 'Profile picture' : 'Profile initials'}
        >
          {url /* Blob URLs are created only from the authenticated image response. */ ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" className="size-full object-cover" />
          ) : (
            initials
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="subheading wrap-anywhere">{user.fullName}</h2>
          <p className="text-sm text-muted">Roll No · {user.rollOrEmpId}</p>
          <p className="text-sm text-muted">{info.program ?? 'Program not assigned'}</p>
        </div>
        {!editing && (
          <Link href="/student/profile" className="text-link text-sm font-semibold">
            Edit profile
          </Link>
        )}
      </div>
      {editing && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <label className="secondary cursor-pointer">
            Upload picture
            <input
              className="sr-only"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void update(file);
              }}
            />
          </label>
          <button
            type="button"
            className="secondary"
            disabled={busy || !url}
            onClick={() => void update()}
          >
            Remove picture
          </button>
          <span className="text-sm text-muted">PNG, JPEG or WebP · up to 2 MB</span>
        </div>
      )}
      {editing && message && (
        <p className="mt-3 text-sm text-muted" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
