import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Field, FormActions, useUnsaved } from '@/components/ui/form';
import { api, messageOf, RequestError, single } from '@/lib/auth/client';
import {
  confirmedEnrollment,
  withdrawalCase,
  withdrawalRequest,
  type EligibleOfferings,
  type EligibleSection,
  type OwnEnrollment,
  type WithdrawalRequest,
} from '@/modules/enrollment/dto';
import { useAccount } from '../shell';
import { ScheduleSummary } from './sections';

type Actions = { close: () => void; saved: (message: string) => void; refresh: () => void };

export function EnrollDialog({
  row,
  load,
  close,
  saved,
  refresh,
}: Actions & { row: EligibleSection; load: EligibleOfferings }) {
  const { auth } = useAccount();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const { isPending, mutate, error } = useMutation({
    mutationKey: ['enroll'],
    mutationFn: () =>
      api('enrollments', single(confirmedEnrollment), {
        auth,
        method: 'POST',
        body: { offeringId: row.offeringId },
        idempotencyKey,
      }),
    onSuccess: ({ data }) => {
      saved(`Enrollment confirmed for ${data.courseCode} · Section ${row.section}.`);
    },
    onError: (error) => {
      if (error instanceof RequestError && error.status === 409) refresh();
    },
  });
  const latest = load.offerings.find((s) => s.offeringId === row.offeringId);
  const seats = latest?.remainingSeats ?? row.remainingSeats;
  const uncertain = error && (!(error instanceof RequestError) || error.status >= 500);
  const blocked = !uncertain && (!latest || latest.blockingReasons.length > 0);
  const details = (
    <div className="grid gap-4 text-sm wrap-anywhere">
      <div>
        <h3 className="font-semibold">
          {row.courseCode} · {row.courseTitle}
        </h3>
        <p className="mt-1 text-muted">
          Section {row.section} · {row.teacherName} · {row.credits}{' '}
          {row.credits === 1 ? 'credit' : 'credits'}
        </p>
      </div>
      <div>
        <p className="mb-2 text-xs font-medium text-muted">
          {seats} {seats === 1 ? 'seat' : 'seats'} remaining · {load.window.timezone}
        </p>
        <ScheduleSummary slots={latest?.schedule ?? row.schedule} />
      </div>
      {error ? (
        <p role="alert" className="feedback">
          {uncertain
            ? 'Confirmation not received. Retry here with the same request or refresh My Enrollments to check your status.'
            : messageOf(error)}
        </p>
      ) : blocked ? (
        <p className="feedback" role="alert">
          This section is no longer available. Check the updated list.
        </p>
      ) : (
        <p className="rounded-lg bg-canvas p-3">
          Credit load after enrollment:{' '}
          <strong>
            {load.currentCredits + row.credits} / {load.creditCap}
          </strong>
        </p>
      )}
    </div>
  );
  if (blocked && !isPending)
    return (
      <Dialog title="Enrollment unavailable" close={close}>
        {details}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close}>
            Close
          </button>
        </div>
      </Dialog>
    );
  return (
    <ConfirmDialog
      title="Confirm enrollment"
      busy={isPending}
      confirm={() => {
        mutate();
      }}
      close={close}
    >
      {details}
    </ConfirmDialog>
  );
}

export function WithdrawalDialog({ row, close, saved, refresh }: Actions & { row: OwnEnrollment }) {
  const { auth } = useAccount();
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<WithdrawalRequest>({
    resolver: zodResolver(withdrawalRequest),
    defaultValues: {
      subject: `Withdrawal from ${row.courseCode} · Section ${row.section}`,
      details: '',
    },
  });
  const { mutate, error, isPending } = useMutation({
    mutationFn: (body: WithdrawalRequest) =>
      api(`enrollments/${row.id}/withdrawal`, single(withdrawalCase), {
        auth,
        method: 'POST',
        body,
      }),
    onSuccess: ({ data }) => {
      saved(
        `Withdrawal request ${data.caseNo} submitted for ${row.courseCode}. You remain enrolled pending approval.`,
      );
    },
    onError: (error) => {
      if (error instanceof RequestError && error.status === 409) refresh();
    },
  });
  useUnsaved(isDirty);
  function cancel() {
    if (!isDirty || window.confirm('Discard unsaved changes?')) close();
  }
  return (
    <Dialog title="Request withdrawal" busy={isPending} close={cancel}>
      <form
        noValidate
        onSubmit={(event) =>
          void handleSubmit((body) => {
            mutate(body);
          })(event)
        }
      >
        <h3 className="font-semibold wrap-anywhere">
          {row.courseCode} · {row.courseTitle}
        </h3>
        <p className="mt-2 mb-5 text-sm text-muted">
          Your seat and credits stay in place until an Admin approves the request. This does not
          change your fees.
        </p>
        <div className="grid gap-4">
          <Field label="Subject" error={errors.subject?.message}>
            <input
              className="control"
              required
              maxLength={160}
              aria-invalid={!!errors.subject}
              {...register('subject')}
            />
          </Field>
          <Field label="Details" error={errors.details?.message}>
            <textarea
              className="control"
              required
              maxLength={2000}
              rows={4}
              aria-invalid={!!errors.details}
              {...register('details')}
            />
          </Field>
        </div>
        <FormActions
          submit="Submit request"
          busy={isPending}
          close={cancel}
          error={error ? messageOf(error) : undefined}
        />
      </form>
    </Dialog>
  );
}
