'use client';

import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  ChevronRight,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Brand } from '@/components/ui/brand';
import { ThemePicker } from '@/components/ui/theme-picker';
import { api, leave, messageOf, signOut, single, type BrowserSession } from '@/lib/auth/client';
import { homes, roleLabels } from '@/modules/auth/policy';
import { profile, type ProfileDto } from '@/modules/users/dto';
import { ProfileForm } from './profile';

const Account = createContext<{ auth: BrowserSession; user: ProfileDto; edit: () => void } | null>(
  null,
);
export function useAccount() {
  const context = useContext(Account);
  if (!context) throw new Error('Portal required.');
  return context;
}

export function Avatar({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="grid size-9 shrink-0 place-items-center rounded-full bg-action/10 text-[13px] font-semibold text-action"
    >
      {initials}
    </span>
  );
}

function Navigation({ close }: { close?: () => void }) {
  const { user, auth, edit } = useAccount();
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const routes = [
    {
      href: homes[user.role],
      title: 'Overview',
      Icon: LayoutDashboard,
      capability: 'dashboard.view',
    },
    { href: '/admin/people', title: 'People', Icon: Users, capability: 'users.manage' },
  ];
  async function logout() {
    setBusy(true);
    try {
      await signOut(auth);
    } catch (error) {
      setError(messageOf(error));
      setBusy(false);
    }
  }
  return (
    <nav
      aria-label="Portal"
      className="flex h-full flex-col overflow-y-auto bg-[#102a43] text-[#d9e6f1]"
    >
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 pr-2 pl-5">
        <Brand compact />
        {close && (
          <button
            type="button"
            className="icon-button text-white hover:text-white"
            aria-label="Close menu"
            onClick={close}
          >
            <X size={20} />
          </button>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 px-3 py-7">
        <p className="nav-label">{roleLabels[user.role]} portal</p>
        {routes
          .filter((route) => user.capabilities.includes(route.capability))
          .map(({ href, title, Icon }) => (
            <Link
              key={href}
              className="nav-item"
              href={href}
              aria-current={path === href ? 'page' : undefined}
              onClick={() => close?.()}
            >
              <Icon size={19} />
              {title}
            </Link>
          ))}
        <p className="nav-label mt-6 border-t border-white/10 pt-6">Account</p>
        <button
          type="button"
          className="nav-item"
          onClick={() => {
            close?.();
            edit();
          }}
        >
          <UserRound size={19} />
          My profile
        </button>
        <Link
          className="nav-item"
          href={`/change-password?next=${encodeURIComponent(path)}`}
          onClick={() => close?.()}
        >
          <KeyRound size={19} />
          Change password
        </Link>
      </div>
      <div aria-hidden="true" className="campus-illustration mx-4 h-24 bg-[#6292ae]" />
      <div className="mx-3 border-t border-white/10 py-4">
        {error && (
          <p className="px-3 py-2 text-sm text-[#fda29b]" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="nav-item w-full"
          onClick={() => {
            void logout();
          }}
          disabled={busy}
        >
          <LogOut size={19} />
          Sign out
        </button>
      </div>
    </nav>
  );
}

function Header() {
  const { user, auth, edit } = useAccount();
  const drawer = useRef<HTMLDialogElement>(null);
  const home = homes[user.role];
  const path = usePathname();
  return (
    <header className="flex h-16 items-center justify-between gap-2 border-b border-line bg-surface px-3 sm:px-6 wide:px-8 print:hidden">
      <div className="flex items-center gap-2 text-sm font-medium">
        <button
          type="button"
          className="icon-button -ml-2 wide:hidden"
          onClick={() => {
            drawer.current?.showModal();
          }}
          aria-label="Open menu"
          aria-haspopup="dialog"
        >
          <Menu size={22} />
        </button>
        <dialog
          aria-label="Menu"
          ref={drawer}
          className="m-0 h-dvh max-h-none w-[268px] bg-transparent backdrop:bg-[#071c30]/55"
        >
          <Navigation close={() => drawer.current?.close()} />
        </dialog>
        <Link href={home} className="hidden py-3 text-muted hover:underline sm:block">
          {roleLabels[user.role]} portal
        </Link>
        <ChevronRight size={15} className="hidden text-muted sm:block" />
        <span aria-current="page">{path === home ? 'Overview' : 'People'}</span>
      </div>
      <div className="flex items-center gap-3 sm:gap-5">
        <ThemePicker initial={user.theme} auth={auth} />
        <div className="h-7 w-px bg-line" />
        <button
          type="button"
          onClick={edit}
          className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-3 rounded-lg text-left hover:text-action"
          aria-label="Edit my profile"
        >
          <Avatar name={user.fullName} />
          <span className="hidden max-w-52 text-sm font-semibold md:block">
            <span className="block truncate">{user.fullName}</span>
            <span className="block text-xs font-normal text-muted">{roleLabels[user.role]}</span>
          </span>
        </button>
      </div>
    </header>
  );
}

type Props = { initial: ProfileDto; csrfToken: string; expiresAt: number; children: ReactNode };
export function Portal({ initial, csrfToken, expiresAt, children }: Props) {
  const [cache] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  const auth = useMemo(() => ({ csrfToken, cache }), [csrfToken, cache]);
  const [editing, setEditing] = useState(false);
  const { data: user } = useQuery(
    {
      queryKey: ['me', initial.id],
      initialData: initial,
      refetchOnMount: false,
      refetchInterval: 60_000,
      queryFn: async ({ signal }) => {
        const { data } = await api('me', single(profile), { auth, signal });
        if (data.id !== initial.id || data.mustChangePassword) {
          leave(auth, true);
          return initial;
        }
        return data;
      },
    },
    cache,
  );
  useEffect(() => {
    const timer = setTimeout(() => {
      leave(auth, true);
    }, expiresAt - Date.now());
    function restore(event: PageTransitionEvent) {
      if (event.persisted) location.reload();
    }
    window.addEventListener('pageshow', restore);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pageshow', restore);
    };
  }, [auth, expiresAt]);
  const edit = () => {
    setEditing(true);
  };
  return (
    <QueryClientProvider client={cache}>
      <Account value={{ user, auth, edit }}>
        <div className="flex min-h-dvh">
          <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 wide:block print:hidden">
            <Navigation />
          </aside>
          <div className="min-w-0 flex-1">
            <Header />
            <main id="main" className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 wide:p-8">
              {children}
            </main>
          </div>
        </div>
        {editing && (
          <ProfileForm
            auth={auth}
            user={user}
            close={() => {
              setEditing(false);
            }}
          />
        )}
      </Account>
    </QueryClientProvider>
  );
}
