import { notFound } from 'next/navigation';
import { Frame } from '@/app/login/frame';
import { setupAvailable } from '@/modules/setup/service';
import { SetupForm } from './setup-form';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Administrator setup' };
export default async function SetupPage() {
  if (!(await setupAvailable())) notFound();
  return (
    <Frame>
      <SetupForm />
    </Frame>
  );
}
