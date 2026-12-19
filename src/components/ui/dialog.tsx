'use client';

import { X } from 'lucide-react';
import { useLayoutEffect, useId, useRef, type ReactNode } from 'react';

export function Dialog({
  title,
  close,
  busy,
  drawer = false,
  children,
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  drawer?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector('input')?.focus();
    return () => {
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={label}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
      className={`m-auto max-h-[min(90dvh,calc(100dvh-1.5rem))] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-[#071c30]/55 ${drawer ? 'max-md:mr-0 max-md:h-dvh max-md:max-h-none max-md:max-w-[min(85vw,24rem)] max-md:rounded-r-none' : ''}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-line py-2 pr-3 pl-4 sm:py-3 sm:pl-6">
        <h2 id={label} className="text-lg font-semibold tracking-tight">
          {title}
        </h2>
        <button
          type="button"
          className="icon-button"
          disabled={busy}
          aria-label="Close dialog"
          onClick={close}
        >
          <X size={19} />
        </button>
      </div>
      <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">{children}</div>
    </dialog>
  );
}

export function ConfirmDialog({
  title,
  children,
  busy,
  close,
  confirm,
  danger = false,
}: {
  title: string;
  children: ReactNode;
  busy: boolean;
  close: () => void;
  confirm: () => void;
  danger?: boolean;
}) {
  return (
    <Dialog title={title} busy={busy} close={close}>
      {children}
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={close} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? 'danger-button' : 'primary'}
          onClick={confirm}
          disabled={busy}
        >
          {busy ? 'Please wait…' : title}
        </button>
      </div>
    </Dialog>
  );
}
