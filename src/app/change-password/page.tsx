import { requirePage } from '@/lib/auth/pages';
import { sessionDto } from '@/modules/auth/service';
import { destination } from '@/modules/auth/policy';
import { PasswordForm } from '../login/forms';
import { Frame } from '../login/frame';

export const metadata = { title: 'Change password' };

export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { user, csrfToken } = sessionDto(await requirePage('/change-password'));
  const { next } = await searchParams;
  return (
    <Frame csrfToken={csrfToken}>
      <PasswordForm
        csrfToken={csrfToken}
        forced={user.mustChangePassword}
        next={destination(user.role, typeof next === 'string' ? next : '')}
      />
    </Frame>
  );
}
