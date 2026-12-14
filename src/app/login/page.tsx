import { redirect } from 'next/navigation';
import { pageIdentity } from '@/lib/auth/pages';
import { getEnv } from '@/lib/config/env';
import { demoPassword } from '@/lib/db/demo';
import { destination } from '@/modules/auth/policy';
import { LoginForm } from './forms';
import { Frame } from './frame';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const path = typeof next === 'string' ? next : '';
  const identity = await pageIdentity();
  if (identity) {
    const home = destination(identity.user.role, path);
    redirect(
      identity.user.mustChangePassword ? `/change-password?next=${encodeURIComponent(home)}` : home,
    );
  }
  const env = getEnv();
  return (
    <Frame>
      <LoginForm
        next={path}
        demoMode={env.DEMO_MODE && env.APP_ENV !== 'production'}
        password={demoPassword(env)}
      />
    </Frame>
  );
}
