'use client';

import { ErrorState } from '@/components/ui/feedback';

export default function PortalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-lg p-6">
      <ErrorState error={error} retry={reset} />
    </main>
  );
}
