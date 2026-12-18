'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type SyntheticEvent } from 'react';
import { z } from 'zod';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { Field, FormActions, Saved } from '@/components/ui/form';
import { api, messageOf, single } from '@/lib/auth/client';
import { program } from '@/modules/catalog/dto';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { invoice, pkr, type Invoice } from './types';
import { paisa, rupees } from './money';
import { VoucherPrint } from './voucher-print';
const template = z.object({
  id: z.string(),
  programId: z.string(),
  termId: z.string(),
  revision: z.number(),
  lines: z.array(z.object({ label: z.string(), amountMinor: z.number() })),
});
type Student = { id: string; label: string };
type Line = { label: string; amount: string };
type Split = { key: string; dueDate: string; amount: string };
type Modal = 'draft' | 'template' | 'edit' | 'issue' | 'void' | 'post' | 'reverse' | null;
export function FinanceWorkspace({
  id,
  students,
}: {
  id?: string | undefined;
  students: Student[];
}) {
  const { user, auth, info } = useAccount();
  const cache = useQueryClient();
  const admin = user.role === 'ADMIN';
  const draft = admin || user.capabilities.includes('finance.draft');
  const post = admin || user.capabilities.includes('finance.post');
  const [tab, setTab] = useState<'invoices' | 'templates'>('invoices');
  const [filter, setFilter] = useState('ALL');
  const [programId, setProgram] = useState('');
  const [termId, setTerm] = useState('');
  const [studentId, setStudent] = useState('');
  const [modal, setModal] = useState<Modal>(null);
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [receiptId, setReceipt] = useState('');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState('');
  const [lines, setLines] = useState<Line[]>([{ label: 'Tuition', amount: '50000.00' }]);
  const [splits, setSplits] = useState<Split[]>([]);
  const [key, setKey] = useState('');
  const [notice, setNotice] = useState('');
  const records = useQuery({
    queryKey: ['finance', user.id, id ?? 'list'],
    queryFn: async ({ signal }) =>
      id
        ? (await api(`invoices/${id}`, single(invoice), { auth, signal })).data
        : allPages('invoices', invoice, auth, signal),
    gcTime: 0,
  });
  const programs = useQuery({
    queryKey: ['finance', 'programs', user.id],
    queryFn: ({ signal }) => allPages('programs', program, auth, signal),
    enabled: admin,
    gcTime: 0,
  });
  const templates = useQuery({
    queryKey: ['finance', 'templates', user.id],
    queryFn: ({ signal }) => allPages('finance/templates', template, auth, signal),
    enabled: admin && tab === 'templates',
    gcTime: 0,
  });
  const mutation = useMutation({
    mutationFn: async () => {
      const target = selected ?? (!Array.isArray(records.data) ? records.data : null);
      const targetId = target?.id ?? '';
      let path = '';
      let body: object = {};
      let method: 'POST' | 'PATCH' = 'POST';
      let version: number | undefined;
      if (modal === 'draft') {
        path = 'invoices/drafts';
        body = { studentId, termId };
      }
      if (modal === 'template') {
        path = 'finance/templates';
        body = {
          programId,
          termId,
          lines: lines.map((l) => ({ label: l.label, amountMinor: paisa(l.amount) })),
        };
      }
      if (modal === 'edit') {
        path = `invoices/${targetId}/draft`;
        method = 'PATCH';
        version = target?.version;
        body = {
          lines: lines.map((l) => ({ label: l.label, amountMinor: paisa(l.amount) })),
          installments: splits.map((s) => ({
            key: s.key,
            dueDate: s.dueDate,
            amountMinor: paisa(s.amount),
          })),
        };
      }
      if (modal === 'issue') {
        path = `invoices/${targetId}/issue`;
        body = { version: target?.version };
      }
      if (modal === 'void') {
        path = `invoices/${targetId}/void`;
        body = { reason };
      }
      if (modal === 'post') {
        path = `invoices/${targetId}/receipts`;
        body = { reference, amountMinor: paisa(amount), paidOn };
      }
      if (modal === 'reverse') {
        path = `receipts/${receiptId}/reverse`;
        body = { reason };
      }
      await api(path, z.unknown(), {
        auth,
        method,
        body,
        ...(version !== undefined && { version }),
        ...(['issue', 'post', 'reverse'].includes(modal ?? '') && { idempotencyKey: key }),
      });
    },
    onSuccess: () => {
      setModal(null);
      setReason('');
      setNotice('Finance record saved.');
      void cache.invalidateQueries({ queryKey: ['finance'] });
    },
  });
  function open(next: Modal, row?: Invoice) {
    setSelected(row ?? null);
    setKey(crypto.randomUUID());
    mutation.reset();
    setModal(next);
    if (next === 'edit' && row) {
      setLines(row.lines.map((l) => ({ label: l.label, amount: rupees(l.amountMinor) })));
      setSplits(
        row.installmentAllocations.map((s) => ({
          key: s.key,
          dueDate: s.dueDate,
          amount: rupees(s.amountMinor),
        })),
      );
    }
  }
  const close = () => {
    setModal(null);
  };
  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    mutation.mutate();
  };
  const error = mutation.error ? messageOf(mutation.error) : undefined;
  const row = records.data && !Array.isArray(records.data) ? records.data : null;
  const rows = Array.isArray(records.data)
    ? records.data.filter(
        (r) =>
          filter === 'ALL' ||
          (filter === 'OVERDUE' ? r.overdue : r.state === filter || r.paymentStatus === filter),
      )
    : [];
  const root = admin ? '/admin/finance' : '/staff/finance';
  return (
    <div className="grid min-w-0 gap-4">
      <Saved
        message={notice}
        dismiss={() => {
          setNotice('');
        }}
      />
      <h1 className="heading print:hidden">Finance</h1>
      {records.error ? (
        <ErrorState
          error={records.error}
          retry={() => {
            void records.refetch();
          }}
        />
      ) : !records.data ? (
        <LoadingSkeleton list />
      ) : id && row ? (
        <>
          <Link className="text-link print:hidden" href={root}>
            Back to finance
          </Link>
          <VoucherPrint invoice={row} />
          {row.state === 'ISSUED' && post && (
            <button
              className="primary print:hidden"
              type="button"
              onClick={() => {
                open('post');
              }}
            >
              Post Offline Receipt
            </button>
          )}
          {admin &&
            row.receipts
              ?.filter((r) => !r.reversedAt)
              .map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="secondary print:hidden"
                  onClick={() => {
                    setReceipt(r.id);
                    open('reverse');
                  }}
                >
                  Reverse Receipt · {r.reference}
                </button>
              ))}
        </>
      ) : (
        <>
          {admin && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={tab === 'invoices' ? 'primary' : 'secondary'}
                onClick={() => {
                  setTab('invoices');
                }}
              >
                Invoices &amp; Ledger
              </button>
              <button
                type="button"
                className={tab === 'templates' ? 'primary' : 'secondary'}
                onClick={() => {
                  setTab('templates');
                }}
              >
                Fee Templates
              </button>
            </div>
          )}
          {tab === 'templates' && admin ? (
            <section className="panel grid gap-4 p-6">
              <h2 className="subheading">Fee Templates</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Program filter">
                  <select
                    className="control"
                    value={programId}
                    onChange={(e) => {
                      setProgram(e.target.value);
                    }}
                  >
                    <option value="">All programs</option>
                    {programs.data?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Term filter">
                  <select
                    className="control"
                    value={termId}
                    onChange={(e) => {
                      setTerm(e.target.value);
                    }}
                  >
                    <option value="">All terms</option>
                    {info.terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  open('template');
                }}
              >
                Create Template Revision
              </button>
              {templates.error ? (
                <ErrorState
                  error={templates.error}
                  retry={() => {
                    void templates.refetch();
                  }}
                />
              ) : !templates.data ? (
                <LoadingSkeleton list />
              ) : (
                templates.data
                  .filter(
                    (t) =>
                      (!programId || t.programId === programId) && (!termId || t.termId === termId),
                  )
                  .map((t) => (
                    <p key={t.id} className="rounded border border-line p-3">
                      {programs.data?.find((p) => p.id === t.programId)?.code} ·{' '}
                      {info.terms.find((x) => x.id === t.termId)?.code} · revision {t.revision} ·{' '}
                      {pkr(t.lines.reduce((n, l) => n + l.amountMinor, 0))}
                    </p>
                  ))
              )}
            </section>
          ) : (
            <section className="panel grid gap-4 p-6">
              <h2 className="subheading">Invoices &amp; Ledger</h2>
              <Field label="Filter">
                <select
                  className="control"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                  }}
                >
                  {['ALL', 'DRAFT', 'ISSUED', 'VOID', 'UNPAID', 'PARTIAL', 'PAID', 'OVERDUE'].map(
                    (s) => (
                      <option key={s}>{s}</option>
                    ),
                  )}
                </select>
              </Field>
              {draft && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    open('draft');
                  }}
                >
                  Create Draft Invoice
                </button>
              )}
              {!rows.length ? (
                <EmptyState title="No invoices">Invoices will appear here.</EmptyState>
              ) : (
                rows.map((r) => (
                  <article key={r.id} className="grid gap-3 rounded-xl border border-line p-5">
                    <div className="flex flex-wrap justify-between gap-2">
                      <Link className="text-link font-semibold" href={`${root}/invoices/${r.id}`}>
                        {r.voucherNo ??
                          `Draft · ${students.find((s) => s.id === r.studentId)?.label ?? r.id}`}
                      </Link>
                      <StatusBadge>
                        {r.state} {r.paymentStatus ?? ''}
                      </StatusBadge>
                    </div>
                    <p className="text-sm">Balance {pkr(r.balanceMinor)}</p>
                    {admin && (
                      <div className="flex flex-wrap gap-2">
                        {r.state === 'DRAFT' && (
                          <>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => {
                                open('edit', r);
                              }}
                            >
                              Edit Draft
                            </button>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => {
                                open('issue', r);
                              }}
                            >
                              Issue Invoice
                            </button>
                          </>
                        )}
                        {r.state === 'ISSUED' && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              open('void', r);
                            }}
                          >
                            Void Invoice
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                ))
              )}
            </section>
          )}
        </>
      )}
      {modal === 'issue' && (
        <ConfirmDialog
          title="Issue Invoice"
          busy={mutation.isPending}
          close={close}
          confirm={() => {
            mutation.mutate();
          }}
        >
          <p>Issue this voucher with its current installments?</p>
          {error && (
            <p role="alert" className="feedback">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
      {modal && modal !== 'issue' && (
        <Dialog
          title={
            {
              draft: 'Create Draft Invoice',
              template: 'Create Template Revision',
              edit: 'Edit Draft',
              void: 'Void Invoice',
              post: 'Post Offline Receipt',
              reverse: 'Reverse Receipt',
            }[modal]
          }
          close={close}
          busy={mutation.isPending}
        >
          <form onSubmit={submit} className="grid gap-3">
            {modal === 'draft' && (
              <Field label="Student">
                <select
                  required
                  className="control"
                  value={studentId}
                  onChange={(e) => {
                    setStudent(e.target.value);
                  }}
                >
                  <option value="">Select student</option>
                  {students.map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {modal === 'template' && (
              <Field label="Program">
                <select
                  required
                  className="control"
                  value={programId}
                  onChange={(e) => {
                    setProgram(e.target.value);
                  }}
                >
                  <option value="">Select program</option>
                  {programs.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {(modal === 'draft' || modal === 'template') && (
              <Field label="Term">
                <select
                  required
                  className="control"
                  value={termId}
                  onChange={(e) => {
                    setTerm(e.target.value);
                  }}
                >
                  <option value="">Select term</option>
                  {info.terms
                    .filter((t) => t.status !== 'CLOSED')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            {(modal === 'template' || modal === 'edit') && (
              <>
                <h3 className="font-semibold">Fee lines</h3>
                {lines.map((l, i) => (
                  <div className="grid gap-2 sm:grid-cols-2" key={i}>
                    <Field label={`Line ${String(i + 1)} label`}>
                      <input
                        required
                        className="control"
                        value={l.label}
                        onChange={(e) => {
                          setLines(
                            lines.map((x, n) => (n === i ? { ...x, label: e.target.value } : x)),
                          );
                        }}
                      />
                    </Field>
                    <Field label={`Line ${String(i + 1)} amount PKR`}>
                      <input
                        required
                        className="control"
                        inputMode="decimal"
                        value={l.amount}
                        onChange={(e) => {
                          setLines(
                            lines.map((x, n) => (n === i ? { ...x, amount: e.target.value } : x)),
                          );
                        }}
                      />
                    </Field>
                    <button
                      type="button"
                      className="secondary"
                      disabled={lines.length === 1}
                      onClick={() => {
                        setLines(lines.filter((_, n) => n !== i));
                      }}
                    >
                      Remove line
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setLines([...lines, { label: '', amount: '' }]);
                  }}
                >
                  Add line
                </button>
              </>
            )}
            {modal === 'edit' && (
              <>
                <h3 className="font-semibold">Installments</h3>
                {splits.map((s, i) => (
                  <div key={i} className="grid gap-2">
                    <Field label={`Installment ${String(i + 1)} key`}>
                      <input
                        required
                        className="control"
                        value={s.key}
                        onChange={(e) => {
                          setSplits(
                            splits.map((x, n) => (n === i ? { ...x, key: e.target.value } : x)),
                          );
                        }}
                      />
                    </Field>
                    <Field label={`Installment ${String(i + 1)} due date`}>
                      <input
                        type="date"
                        required
                        className="control"
                        value={s.dueDate}
                        onChange={(e) => {
                          setSplits(
                            splits.map((x, n) => (n === i ? { ...x, dueDate: e.target.value } : x)),
                          );
                        }}
                      />
                    </Field>
                    <Field label={`Installment ${String(i + 1)} amount PKR`}>
                      <input
                        required
                        className="control"
                        value={s.amount}
                        onChange={(e) => {
                          setSplits(
                            splits.map((x, n) => (n === i ? { ...x, amount: e.target.value } : x)),
                          );
                        }}
                      />
                    </Field>
                    <button
                      type="button"
                      className="secondary"
                      disabled={splits.length === 1}
                      onClick={() => {
                        setSplits(splits.filter((_, n) => n !== i));
                      }}
                    >
                      Remove installment
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setSplits([
                      ...splits,
                      { key: `inst-${String(splits.length + 1)}`, dueDate: '', amount: '' },
                    ]);
                  }}
                >
                  Add installment
                </button>
              </>
            )}
            {(modal === 'void' || modal === 'reverse') && (
              <Field label="Reason">
                <textarea
                  required
                  className="control"
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                  }}
                />
              </Field>
            )}
            {modal === 'post' && (
              <>
                <Field label="Reference">
                  <input
                    required
                    className="control"
                    value={reference}
                    onChange={(e) => {
                      setReference(e.target.value);
                    }}
                  />
                </Field>
                <Field label="Amount PKR">
                  <input
                    required
                    className="control"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                    }}
                  />
                </Field>
                <Field label="Paid on">
                  <input
                    required
                    type="date"
                    className="control"
                    value={paidOn}
                    onChange={(e) => {
                      setPaidOn(e.target.value);
                    }}
                  />
                </Field>
              </>
            )}
            <FormActions
              submit={
                {
                  draft: 'Create Draft Invoice',
                  template: 'Create Template Revision',
                  edit: 'Save Draft',
                  void: 'Void Invoice',
                  post: 'Post Offline Receipt',
                  reverse: 'Reverse Receipt',
                }[modal]
              }
              close={close}
              busy={mutation.isPending}
              error={error}
            />
          </form>
        </Dialog>
      )}
    </div>
  );
}
