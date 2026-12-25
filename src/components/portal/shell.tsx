'use client';

import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  Bell,
  BookOpen,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  FilePenLine,
  GraduationCap,
  Inbox,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  Settings,
  UserRound,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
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
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, LoadingSkeleton } from '@/components/ui/feedback';
import { applyPreference, ThemePicker } from '@/components/ui/theme-picker';
import { staffGrants, type Role, type StaffGrant } from '@/lib/auth';
import { api, leave, messageOf, signOut, single, type BrowserSession } from '@/lib/auth/client';
import type { portalData } from '@/lib/auth/pages';
import { homes, roleLabels } from '@/modules/auth/policy';
import { profile, type ProfileDto } from '@/modules/users/dto';
import { ProfileForm } from './profile';
import { inbox as inboxSchema } from './communications/types';

type ShellData = Awaited<ReturnType<typeof portalData>>;
type AccountContext = {
  auth: BrowserSession;
  user: ProfileDto;
  edit: () => void;
  info: ShellData['info'];
  termId: string;
};
const Account = createContext<AccountContext | null>(null);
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

export const deskTools = {
  'registry.read': { title: 'Student registry', Icon: GraduationCap },
  'calendar.draft': { title: 'Calendar drafts', Icon: CalendarPlus },
  'finance.draft': { title: 'Fee drafts', Icon: FilePenLine },
  'finance.post': { title: 'Receipt posting', Icon: ReceiptText },
  'cases.triage': { title: 'Case triage', Icon: Inbox },
  'notices.draft': { title: 'Notice drafts', Icon: Megaphone },
} satisfies Record<StaffGrant, { title: string; Icon: LucideIcon }>;

export const deskRoute = (grant: StaffGrant) =>
  grant === 'registry.read'
    ? '/staff/registry'
    : grant === 'cases.triage'
      ? '/staff/cases'
      : grant === 'finance.draft' || grant === 'finance.post'
        ? '/staff/finance'
        : grant === 'calendar.draft'
          ? '/staff/calendar'
          : `/staff?tool=${grant}`;

type Route = { href: string; title: string; Icon: LucideIcon; capability: string };
const routes: Record<Role, Route[]> = {
  ADMIN: [
    { href: '/admin/reports', title: 'Reports', Icon: ClipboardList, capability: 'catalog.manage' },
    { href: '/admin/audit', title: 'Audit logs', Icon: ClipboardList, capability: 'audit.read' },
    {
      href: '/admin/announcements',
      title: 'Announcements',
      Icon: Megaphone,
      capability: 'catalog.manage',
    },
    { href: '/admin/people', title: 'People', Icon: Users, capability: 'users.manage' },
    {
      href: '/admin/academics',
      title: 'Academics',
      Icon: GraduationCap,
      capability: 'catalog.manage',
    },
    {
      href: '/admin/calendar',
      title: 'Calendar',
      Icon: CalendarRange,
      capability: 'calendar.publish',
    },
    {
      href: '/admin/attendance',
      title: 'Attendance',
      Icon: ClipboardCheck,
      capability: 'catalog.manage',
    },
    { href: '/admin/results', title: 'Results', Icon: GraduationCap, capability: 'catalog.manage' },
    { href: '#enrollment', title: 'Enrollment', Icon: BookOpen, capability: 'catalog.manage' },
    { href: '/admin/finance', title: 'Finance', Icon: Wallet, capability: 'finance.issue' },
    { href: '/admin/settings', title: 'Settings', Icon: Settings, capability: 'catalog.manage' },
    {
      href: '/admin/datesheets',
      title: 'DateSheet',
      Icon: CalendarDays,
      capability: 'catalog.manage',
    },
  ],
  TEACHER: [
    {
      href: '/teacher/reports',
      title: 'Reports',
      Icon: ClipboardList,
      capability: 'sections.assigned',
    },
    {
      href: '/teacher/announcements',
      title: 'Announcements',
      Icon: Megaphone,
      capability: 'sections.assigned',
    },
    {
      href: '/teacher/calendar',
      title: 'Classes',
      Icon: CalendarRange,
      capability: 'sections.assigned',
    },
    {
      href: '/teacher/attendance',
      title: 'Attendance',
      Icon: ClipboardList,
      capability: 'attendance.record',
    },
    {
      href: '/teacher/assessments',
      title: 'Assessments',
      Icon: FilePenLine,
      capability: 'results.publish',
    },
    {
      href: '/teacher/results',
      title: 'Results',
      Icon: GraduationCap,
      capability: 'results.publish',
    },
  ],
  STUDENT: [
    {
      href: '/student/announcements',
      title: 'Announcements',
      Icon: Megaphone,
      capability: 'notifications.self',
    },
    {
      href: '/student/enrollment',
      title: 'Enrollment',
      Icon: BookOpen,
      capability: 'enrollment.self',
    },
    {
      href: '/student/calendar',
      title: 'Timetable',
      Icon: CalendarRange,
      capability: 'enrollment.self',
    },
    {
      href: '/student/attendance',
      title: 'Attendance',
      Icon: ClipboardCheck,
      capability: 'attendance.self',
    },
    { href: '/student/results', title: 'Results', Icon: GraduationCap, capability: 'results.self' },
    { href: '/student/finance', title: 'Fees', Icon: Wallet, capability: 'invoices.self' },
    {
      href: '/student/datesheets',
      title: 'DateSheet',
      Icon: CalendarDays,
      capability: 'enrollment.self',
    },
  ],
  STAFF: [
    { href: '/staff/reports', title: 'Reports', Icon: ClipboardList, capability: 'reports.staff' },
    {
      href: '/staff/announcements',
      title: 'Announcements',
      Icon: Megaphone,
      capability: 'notifications.self',
    },
    {
      href: '/staff/calendar',
      title: 'Calendar',
      Icon: CalendarRange,
      capability: 'calendar.draft',
    },
    ...staffGrants
      .filter((grant) => grant !== 'cases.triage' && grant !== 'notices.draft')
      .map((grant) => ({
        ...deskTools[grant],
        href: grant === 'calendar.draft' ? '/staff?tool=calendar.draft' : deskRoute(grant),
        capability: grant,
      })),
  ],
};

function Navigation({
  close,
  toggle,
  expanded = false,
}: {
  close?: () => void;
  toggle?: () => void;
  expanded?: boolean;
}) {
  const { user, termId, auth } = useAccount();
  const path = usePathname();
  const query = useSearchParams();
  const home = homes[user.role];
  const term = termId ? `termId=${termId}` : '';
  const overview = term ? `${home}?${term}` : home;
  const current =
    path !== home
      ? path
      : query.get('view') === 'profile'
        ? '?view=profile'
        : query.has('tool')
          ? `${home}?tool=${query.get('tool') ?? ''}`
          : home;
  const compact = toggle && !expanded;
  const text = compact ? 'md:max-wide:sr-only' : '';
  const item = `nav-item ${compact ? 'md:max-wide:justify-center md:max-wide:px-0' : ''}`;
  const links: Route[] = [
    { href: home, title: 'Overview', Icon: LayoutDashboard, capability: 'dashboard.view' },
    ...routes[user.role],
  ];
  return (
    <nav
      aria-label="Portal"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) toggle?.();
      }}
      className="flex h-full flex-col overflow-y-auto bg-[#102a43] text-[#d9e6f1]"
    >
      <div
        className={`flex h-16 shrink-0 items-center justify-between border-b border-white/10 pr-2 pl-5 ${compact ? 'md:max-wide:justify-center md:max-wide:px-0' : ''}`}
      >
        <div className={compact ? 'md:max-wide:hidden' : ''}>
          <Brand compact />
        </div>
        {toggle && (
          <button
            type="button"
            className="icon-button text-white hover:text-white wide:hidden"
            onClick={toggle}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {expanded ? <PanelLeftClose size={20} /> : <PanelLeftOpen size={20} />}
          </button>
        )}
        {close && !toggle && (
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
        <p className={`nav-label ${text}`}>{roleLabels[user.role]} portal</p>
        {links
          .filter((link) =>
            link.capability === 'reports.staff'
              ? !!user.departmentId &&
                ['registry.read', 'finance.draft', 'finance.post'].some((grant) =>
                  user.capabilities.includes(grant),
                )
              : user.capabilities.includes(link.capability),
          )
          .map(({ href, title, Icon }) => {
            const target = href.startsWith('#')
              ? `${overview}${href}`
              : term &&
                  (href.startsWith(`${home}?`) ||
                    href === home ||
                    href === `${home}/calendar` ||
                    href === `${home}/qa` ||
                    href === `${home}/attendance` ||
                    href === `${home}/results` ||
                    href === '/teacher/assessments' ||
                    href === '/student/enrollment')
                ? `${href}${href.includes('?') ? '&' : '?'}${term}`
                : href;
            return (
              <Link
                key={`${href}-${title}`}
                href={target}
                title={title}
                className={item}
                aria-current={current === href ? 'page' : undefined}
                onClick={() => close?.()}
              >
                <Icon size={19} />
                <span className={text}>{title}</span>
              </Link>
            );
          })}
        <div className="mt-5 mb-2 border-t border-white/10 pt-6">
          <p className={`nav-label mb-0 ${text}`}>Account</p>
        </div>
        <Link
          href={
            user.role === 'STUDENT'
              ? '/student/profile'
              : `${home}?view=profile${term ? `&${term}` : ''}`
          }
          className={item}
          title="My profile"
          aria-current={
            current === '?view=profile' || current === '/student/profile' ? 'page' : undefined
          }
          onClick={() => close?.()}
        >
          <UserRound size={19} />
          <span className={text}>My profile</span>
        </Link>
        <Link
          className={item}
          title="Change password"
          href={`/change-password?next=${encodeURIComponent(path)}`}
          onClick={() => close?.()}
        >
          <KeyRound size={19} />
          <span className={text}>Change password</span>
        </Link>
      </div>
      {close && !toggle && (
        <button
          type="button"
          className="nav-item mx-3 mb-3 md:hidden"
          onClick={() => {
            void signOut(auth);
          }}
        >
          <LogOut size={19} /> Sign out
        </button>
      )}
      <div
        aria-hidden="true"
        className={`campus-illustration mx-4 mb-6 h-24 bg-[#6292ae] ${compact ? 'md:max-wide:hidden' : ''}`}
      />
    </nav>
  );
}

function Header() {
  const { user, auth, info, termId } = useAccount();
  const drawer = useRef<HTMLDialogElement>(null);
  const home = homes[user.role];
  const router = useRouter();
  const path = usePathname();
  const notifications = useQuery({
    queryKey: ['notifications', user.id, false, 1],
    queryFn: async ({ signal }) =>
      (
        await api('notifications?unreadOnly=false&page=1&pageSize=20', single(inboxSchema), {
          auth,
          signal,
        })
      ).data,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });
  const unreadCount = notifications.data?.unreadCount ?? info.unreadCount;
  const [inboxOpen, setInboxOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected =
    info.terms.find((t) => t.id === termId) ?? info.terms.find((t) => t.status === 'ACTIVE');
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
    <>
      <header className="flex min-h-16 items-center justify-between border-b border-line bg-surface pt-[env(safe-area-inset-top)] pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(0.5rem,env(safe-area-inset-left))] md:gap-2 md:px-5 lg:gap-4 wide:px-8 print:hidden">
        <button
          type="button"
          className="icon-button md:hidden"
          onClick={() => drawer.current?.showModal()}
          aria-label="Open menu"
          aria-haspopup="dialog"
        >
          <Menu size={22} />
        </button>
        <dialog
          aria-label="Menu"
          ref={drawer}
          onClick={(event) => {
            if (event.target === event.currentTarget) drawer.current?.close();
          }}
          className="m-0 h-dvh max-h-none w-[min(85vw,320px)] max-w-[85vw] bg-transparent pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop:bg-[#071c30]/55"
        >
          <Navigation close={() => drawer.current?.close()} />
        </dialog>
        <div className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold md:text-base">
          <Landmark className="hidden shrink-0 text-action md:block" size={20} aria-hidden />
          <span
            title={info.institution === 'Campus Atlas' ? 'UMS' : info.institution}
            className="min-w-0 truncate"
          >
            {info.institution === 'Campus Atlas' ? 'UMS' : info.institution}
          </span>
        </div>
        {![
          '/student/enrollment',
          '/student/results',
          '/student/datesheets',
          '/admin/datesheets',
        ].includes(path) && (
          <label className="term-picker relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted md:w-auto md:max-w-44">
            <CalendarDays
              size={18}
              className="pointer-events-none absolute md:left-3"
              aria-hidden
            />
            <select
              aria-label="Academic term"
              className="control cursor-pointer appearance-none truncate pl-10 font-medium max-md:px-0 max-md:opacity-0 md:pr-8"
              value={selected?.id ?? ''}
              disabled={!info.terms.length}
              onChange={(event) => {
                const destination =
                  path === `${home}/calendar` ||
                  path === `${home}/qa` ||
                  path === `${home}/attendance` ||
                  path === `${home}/results` ||
                  path === '/teacher/assessments' ||
                  path === '/student/enrollment'
                    ? path
                    : home;
                const detail = path.match(/^\/teacher\/(attendance|assessments|results)\//);
                router.push(
                  `${detail ? `/teacher/${detail[1] ?? ''}` : destination}?termId=${event.target.value}`,
                );
              }}
            >
              {!selected && (
                <option value="" disabled>
                  No active term
                </option>
              )}
              {info.terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.code}
                </option>
              ))}
            </select>
            <ChevronDown
              size={16}
              aria-hidden
              className="pointer-events-none absolute right-2 hidden md:block"
            />
          </label>
        )}
        <ThemePicker initial={user.theme} auth={auth} compact />
        <button
          type="button"
          onClick={() => {
            setInboxOpen(true);
            void notifications.refetch();
          }}
          aria-haspopup="dialog"
          className="icon-button relative"
          aria-label={`Notifications, ${String(unreadCount)} unread`}
        >
          <Bell size={20} />
          <span
            className={`absolute top-0 right-0 grid min-h-4 min-w-4 place-items-center rounded-full px-1 text-[10px]/4 ring-2 ring-surface ${unreadCount ? 'bg-action text-on-action' : 'bg-canvas text-muted'}`}
          >
            {unreadCount}
          </span>
        </button>
        <div className="hidden h-7 w-px bg-line md:block" />
        <Link
          href={`${home}?view=profile${termId ? `&termId=${termId}` : ''}`}
          aria-label="View my profile"
          className="hidden min-h-11 min-w-11 items-center justify-center gap-3 rounded-lg hover:text-action md:flex"
        >
          <Avatar name={user.fullName} />
          <span className="hidden max-w-48 text-sm font-semibold lg:block">
            <span className="block truncate">{user.fullName}</span>
            <span className="block text-xs font-normal text-muted">{roleLabels[user.role]}</span>
          </span>
        </Link>
        <button
          className="icon-button hidden md:inline-flex"
          title="Sign out"
          aria-label="Sign out"
          onClick={() => {
            void logout();
          }}
          disabled={busy}
        >
          <LogOut size={19} />
        </button>
      </header>
      {error && (
        <p className="feedback m-4" role="alert">
          {error}
        </p>
      )}
      {inboxOpen && (
        <Dialog
          title="Unread notifications"
          close={() => {
            setInboxOpen(false);
          }}
          drawer
        >
          {notifications.isPending ? (
            <LoadingSkeleton list />
          ) : notifications.data?.data.filter((n) => !n.readAt).length ? (
            <ul className="divide-y divide-line">
              {notifications.data.data
                .filter((n) => !n.readAt)
                .slice(0, 5)
                .map((n) => (
                  <li key={n.id} className="py-3 text-sm font-medium wrap-anywhere">
                    {n.title}
                  </li>
                ))}
            </ul>
          ) : (
            <EmptyState title="All caught up">
              New notifications addressed to you will appear here.
            </EmptyState>
          )}
          <Link
            className="primary mt-3"
            href={`${home}/notifications`}
            onClick={() => {
              setInboxOpen(false);
            }}
          >
            View all notifications
          </Link>
        </Dialog>
      )}
    </>
  );
}

export function PortalShell({
  initial,
  info,
  csrfToken,
  expiresAt,
  children,
}: ShellData & { children: ReactNode }) {
  const [cache] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  const auth = useMemo(() => ({ csrfToken, cache }), [csrfToken, cache]);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const query = useSearchParams();
  const termId = info.terms.find((t) => t.id === query.get('termId'))?.id ?? '';
  const { data: user } = useQuery(
    {
      queryKey: ['me', initial.id],
      initialData: initial,
      refetchOnMount: false,
      refetchInterval: 60_000,
      queryFn: async ({ signal }) => {
        const { data } = await api('me', single(profile), { auth, signal });
        if (data.id !== initial.id || data.role !== initial.role || data.mustChangePassword) {
          leave(auth, true);
          return initial;
        }
        return data;
      },
    },
    cache,
  );
  useEffect(() => {
    applyPreference(user.theme);
  }, [user.theme]);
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
      <Account value={{ user, auth, info, edit, termId }}>
        <div className="flex min-h-dvh print:block print:min-h-0">
          <aside className="sticky top-0 z-20 hidden h-dvh w-[72px] shrink-0 md:block wide:w-[248px] print:hidden">
            <div className={expanded ? 'h-full w-[248px] max-wide:shadow-xl' : 'h-full'}>
              <Navigation
                expanded={expanded}
                toggle={() => {
                  setExpanded(!expanded);
                }}
                close={() => {
                  setExpanded(false);
                }}
              />
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <Header />
            <main
              id="main"
              tabIndex={-1}
              className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 wide:p-8 print:p-0"
            >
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
