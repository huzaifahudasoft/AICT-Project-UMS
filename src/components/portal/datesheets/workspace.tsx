'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/ui/dialog';
import { ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { api, single } from '@/lib/auth/client';
import { useAccount } from '../shell';

const sheet = z.object({
  termId: z.string(),
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  uploadedAt: z.string(),
});
export function DateSheets() {
  const { auth, user, info } = useAccount();
  const cache = useQueryClient();
  const [term, select] = useState(
    info.terms.find((item) => item.status === 'ACTIVE')?.id ?? info.terms[0]?.id ?? '',
  );
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const admin = user.role === 'ADMIN';
  const query = useQuery({
    queryKey: ['datesheets', user.id],
    queryFn: async ({ signal }) =>
      (await api('datesheets', single(sheet.array()), { auth, signal })).data,
  });
  const current = query.data?.find((row) => row.termId === term);
  const termName = info.terms.find((item) => item.id === term)?.code ?? 'Semester';
  async function action(method: 'PUT' | 'DELETE') {
    if (!term || (method === 'PUT' && !file)) return;
    if (
      file &&
      method === 'PUT' &&
      (file.size > 8 * 1024 * 1024 ||
        !['application/pdf', 'image/png', 'image/jpeg'].includes(file.type))
    ) {
      setMessage('Choose a PDF, PNG or JPEG file up to 8 MB.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const data = new FormData();
      if (file && method === 'PUT') data.append('file', file);
      const response = await fetch(`/api/v1/datesheets/${term}`, {
        method,
        headers: { 'X-CSRF-Token': auth.csrfToken },
        ...(method === 'PUT' ? { body: data } : {}),
      });
      if (!response.ok) throw new Error('Upload failed');
      await cache.invalidateQueries({ queryKey: ['datesheets', user.id] });
      setFile(null);
      setConfirm(false);
      setMessage(method === 'PUT' ? 'DateSheet saved.' : 'DateSheet deleted.');
    } catch {
      setMessage('Unable to save changes. Check the file and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-6 wrap-anywhere">
      <h1 className="heading">DateSheet</h1>
      <label className="grid w-full gap-1 text-sm font-medium sm:w-fit">
        Semester
        <select
          className="control min-w-48"
          value={term}
          disabled={!info.terms.length}
          onChange={(event) => {
            select(event.target.value);
            setFile(null);
            setMessage('');
          }}
        >
          {!info.terms.length && <option value="">No semester available</option>}
          {info.terms.map((item) => (
            <option key={item.id} value={item.id}>
              {item.code}
            </option>
          ))}
        </select>
      </label>
      {admin && (
        <section className="panel space-y-4 p-6">
          <h2 className="subheading">Upload or replace DateSheet</h2>
          <label className="field">
            Choose file
            <input
              key={term}
              type="file"
              className="min-h-11 w-full min-w-0 max-w-full text-base"
              accept="application/pdf,image/png,image/jpeg"
              disabled={busy}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
              }}
            />
          </label>
          <p className="text-sm text-muted">PDF, PNG or JPEG · up to 8 MB</p>
          <button
            type="button"
            className="primary w-full sm:w-auto"
            disabled={!file || busy || !term}
            onClick={() => void action('PUT')}
          >
            Upload DateSheet
          </button>
        </section>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data ? (
        <LoadingSkeleton />
      ) : current ? (
        <article className="panel space-y-4 p-6 sm:p-8">
          <h2 className="subheading">{termName}</h2>
          <p className="font-medium wrap-anywhere">{current.filename}</p>
          <p className="text-sm text-muted">
            {current.contentType} · {(current.sizeBytes / 1024).toFixed(1)} KB · Uploaded{' '}
            {new Date(current.uploadedAt).toLocaleDateString('en-GB', { timeZone: 'UTC' })}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <a className="primary" href={`/api/v1/datesheets/${term}/download`}>
              Download DateSheet
            </a>
            {admin && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setConfirm(true);
                }}
              >
                Delete
              </button>
            )}
          </div>
        </article>
      ) : (
        <div className="panel px-6 py-14 text-center">
          <p>Currently No Exam DateSheet Notified!</p>
        </div>
      )}
      {confirm && (
        <ConfirmDialog
          title="Delete DateSheet"
          busy={busy}
          danger
          close={() => {
            setConfirm(false);
          }}
          confirm={() => void action('DELETE')}
        >
          <p>Remove this DateSheet for {termName}?</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
