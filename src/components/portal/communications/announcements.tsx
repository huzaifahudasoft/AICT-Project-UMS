'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { api, messageOf, single } from '@/lib/auth/client';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { date, notice, type Notice } from './types';
type Choices = Record<'OFFERING' | 'DEPARTMENT' | 'PROGRAM', { id: string; label: string }[]>;
export function Announcements({ choices }: { choices: Choices }) {
  const { user, auth } = useAccount();
  const cache = useQueryClient();
  const author = user.role === 'ADMIN' || user.role === 'TEACHER';
  const [status, setStatus] = useState('');
  const [audience, setAudience] = useState('');
  const [editor, setEditor] = useState<Notice | 'new' | null>(null);
  const [confirm, setConfirm] = useState<{ row: Notice; action: 'publish' | 'archive' } | null>(
    null,
  );
  const query = useQuery({
    queryKey: ['announcements', user.id],
    queryFn: ({ signal }) => allPages('announcements', notice, auth, signal),
  });
  const action = useMutation({
    mutationFn: async (value: { row: Notice; action: 'publish' | 'archive' }) =>
      api(`announcements/${value.row.id}/${value.action}`, single(notice), {
        auth,
        method: 'POST',
        body: {},
      }),
    onSuccess: async () => {
      setConfirm(null);
      await cache.invalidateQueries({ queryKey: ['announcements', user.id] });
    },
  });
  const rows =
    query.data?.filter(
      (r) => (!status || r.status === status) && (!audience || r.audience === audience),
    ) ?? [];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="heading">Announcements</h1>
          <p className="text-muted">Updates for your campus community.</p>
        </div>
        {author && (
          <button
            className="primary"
            onClick={() => {
              setEditor('new');
            }}
          >
            Create announcement
          </button>
        )}
      </div>
      {author && (
        <div className="panel flex flex-wrap gap-3 p-4">
          <label>
            Status
            <select
              className="control"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
              }}
            >
              <option value="">All statuses</option>
              {['DRAFT', 'PUBLISHED', 'WITHDRAWN'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Audience
            <select
              className="control"
              value={audience}
              onChange={(e) => {
                setAudience(e.target.value);
              }}
            >
              <option value="">All audiences</option>
              {['ALL', 'ROLE', 'DEPARTMENT', 'PROGRAM', 'OFFERING'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {query.isPending ? (
        <LoadingSkeleton list />
      ) : query.error ? (
        <ErrorState
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : !rows.length ? (
        <div className="panel">
          <EmptyState title="No announcements">There are no announcements to show.</EmptyState>
        </div>
      ) : (
        <div className="grid gap-3">
          {rows.map((row) => {
            const canManage =
              user.role === 'ADMIN' ||
              (user.role === 'TEACHER' && row.authorId === user.id && row.audience === 'OFFERING');
            return (
              <article key={row.id} className="panel min-w-0 space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold wrap-anywhere">{row.title}</h2>
                  <StatusBadge>{row.status}</StatusBadge>
                  <StatusBadge>{row.audience}</StatusBadge>
                </div>
                <p className="whitespace-pre-wrap wrap-anywhere">{row.body}</p>
                <p className="text-sm text-muted">
                  {row.publishedAt
                    ? `Published ${date(row.publishedAt)}`
                    : `Created ${date(row.createdAt)}`}
                  {row.expiresAt ? ` · Expires ${date(row.expiresAt)}` : ''} · Karachi
                </p>
                {canManage && row.status !== 'WITHDRAWN' && (
                  <div className="flex flex-wrap gap-2">
                    {row.status === 'DRAFT' && (
                      <>
                        <button
                          className="secondary"
                          onClick={() => {
                            setEditor(row);
                          }}
                        >
                          Edit draft
                        </button>
                        <button
                          className="primary"
                          onClick={() => {
                            setConfirm({ row, action: 'publish' });
                          }}
                        >
                          Publish
                        </button>
                      </>
                    )}
                    <button
                      className="secondary"
                      onClick={() => {
                        setConfirm({ row, action: 'archive' });
                      }}
                    >
                      Archive
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {editor && (
        <Editor
          key={editor === 'new' ? 'new' : editor.id}
          row={editor === 'new' ? undefined : editor}
          choices={choices}
          close={() => {
            setEditor(null);
          }}
          saved={() => {
            setEditor(null);
            void cache.invalidateQueries({ queryKey: ['announcements', user.id] });
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.action === 'publish' ? 'Publish announcement' : 'Archive announcement'}
          busy={action.isPending}
          close={() => {
            setConfirm(null);
          }}
          confirm={() => {
            action.mutate(confirm);
          }}
        >
          <p>
            {confirm.action === 'publish'
              ? 'Publish this announcement to its intended audience?'
              : 'Remove this announcement from its audience?'}
          </p>
          {action.error && <p role="alert">{messageOf(action.error)}</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}
function Editor({
  row,
  choices,
  close,
  saved,
}: {
  row?: Notice | undefined;
  choices: Choices;
  close: () => void;
  saved: () => void;
}) {
  const { user, auth } = useAccount();
  const [title, setTitle] = useState(row?.title ?? '');
  const [body, setBody] = useState(row?.body ?? '');
  const [audience, setAudience] = useState(
    row?.audience ?? (user.role === 'TEACHER' ? 'OFFERING' : 'ALL'),
  );
  const [target, setTarget] = useState(row?.targetId ?? '');
  const [role, setRole] = useState(row?.targetRole ?? 'STUDENT');
  const [expires, setExpires] = useState(
    row?.expiresAt
      ? new Date(new Date(row.expiresAt).getTime() + 5 * 3600_000).toISOString().slice(0, 16)
      : '',
  );
  const action = useMutation({
    mutationFn: async () =>
      api(row ? `announcements/${row.id}` : 'announcements', single(notice), {
        auth,
        method: row ? 'PATCH' : 'POST',
        ...(row && { version: row.version }),
        body: {
          title,
          body,
          audience,
          targetId: ['DEPARTMENT', 'PROGRAM', 'OFFERING'].includes(audience) ? target : null,
          targetRole: audience === 'ROLE' ? role : null,
          expiresAt: expires ? new Date(`${expires}:00+05:00`).toISOString() : null,
        },
      }),
    onSuccess: saved,
  });
  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    action.mutate();
  }
  const options =
    audience === 'OFFERING' || audience === 'DEPARTMENT' || audience === 'PROGRAM'
      ? choices[audience]
      : [];
  return (
    <Dialog
      title={row ? 'Edit draft' : 'Create announcement'}
      close={close}
      busy={action.isPending}
    >
      <form className="max-h-[65dvh] space-y-3 overflow-y-auto" onSubmit={submit}>
        <label className="block">
          Title
          <input
            className="control"
            value={title}
            required
            maxLength={200}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
          />
        </label>
        <label className="block">
          Message
          <textarea
            className="control"
            value={body}
            required
            maxLength={10000}
            rows={5}
            onChange={(e) => {
              setBody(e.target.value);
            }}
          />
        </label>
        <label className="block">
          Audience
          <select
            className="control"
            value={audience}
            onChange={(e) => {
              setAudience(e.target.value as Notice['audience']);
              setTarget('');
            }}
          >
            {(user.role === 'TEACHER'
              ? ['OFFERING']
              : ['ALL', 'ROLE', 'DEPARTMENT', 'PROGRAM', 'OFFERING']
            ).map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        {audience === 'ROLE' && (
          <label className="block">
            Role
            <select
              className="control"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
              }}
            >
              {['ADMIN', 'TEACHER', 'STUDENT', 'STAFF'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        )}
        {['DEPARTMENT', 'PROGRAM', 'OFFERING'].includes(audience) && (
          <label className="block">
            Target
            <select
              className="control"
              required
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
              }}
            >
              <option value="">Select target</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          Expires at (Karachi, optional)
          <input
            type="datetime-local"
            className="control"
            value={expires}
            onChange={(e) => {
              setExpires(e.target.value);
            }}
          />
        </label>
        {action.error && <p role="alert">{messageOf(action.error)}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={action.isPending}>
            Save draft
          </button>
        </div>
      </form>
    </Dialog>
  );
}
