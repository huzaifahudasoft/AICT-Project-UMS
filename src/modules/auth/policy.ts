import type { Role, StaffGrant } from '@/lib/auth';

export const homes = {
  ADMIN: '/admin',
  TEACHER: '/teacher',
  STUDENT: '/student',
  STAFF: '/staff',
} as const;
export const roleLabels = {
  ADMIN: 'Admin',
  TEACHER: 'Teacher',
  STUDENT: 'Student',
  STAFF: 'Staff',
} as const;

export function destination(role: Role, next?: string | null) {
  const home = homes[role];
  if (!next?.startsWith('/') || next.startsWith('//') || next.includes('\\')) return home;
  const url = URL.parse(next, 'https://campus.invalid');
  if (!url) return home;
  const adminPage =
    role === 'ADMIN' &&
    ([
      '/admin/people',
      '/admin/academics',
      '/admin/settings',
      '/admin/finance',
      '/admin/datesheets',
    ].includes(url.pathname) ||
      /^\/admin\/finance\/invoices\/[a-f0-9]{24}$/i.test(url.pathname));
  const staffPage =
    role === 'STAFF' &&
    (url.pathname === '/staff/registry' ||
      /^\/staff\/finance(?:\/invoices\/[a-f0-9]{24})?$/i.test(url.pathname));
  const studentPage =
    role === 'STUDENT' &&
    (url.pathname === '/student/agenda' ||
      url.pathname === '/student/profile' ||
      url.pathname === '/student/datesheets' ||
      url.pathname === '/student/enrollment' ||
      url.pathname === '/student/finance' ||
      /^\/student\/finance\/invoices\/[a-f0-9]{24}$/i.test(url.pathname));
  if (
    url.pathname !== home &&
    url.pathname !== `${home}/calendar` &&
    url.pathname !== `${home}/announcements` &&
    url.pathname !== `${home}/notifications` &&
    url.pathname !== `${home}/reports` &&
    url.pathname !== `${home}/audit` &&
    !(role !== 'STAFF' && url.pathname === `${home}/attendance`) &&
    !new RegExp(
      `^/${role.toLowerCase()}/qa${role === 'STAFF' ? '' : '(?:/[a-f0-9]{24})?'}$`,
      'i',
    ).test(url.pathname) &&
    !(role === 'TEACHER' && url.pathname === '/teacher/assessments') &&
    !(role !== 'STAFF' && url.pathname === `${home}/results`) &&
    !(
      role !== 'TEACHER' &&
      new RegExp(`^/${role.toLowerCase()}/cases(?:/[a-f0-9]{24})?$`, 'i').test(url.pathname)
    ) &&
    !adminPage &&
    !staffPage &&
    !studentPage
  )
    return home;
  return url.pathname + url.search;
}

const tools = {
  ADMIN: [
    'users.manage',
    'grants.manage',
    'catalog.manage',
    'calendar.publish',
    'finance.issue',
    'cases.decide',
    'audit.read',
  ],
  TEACHER: ['sections.assigned', 'attendance.record', 'marks.enter', 'results.publish'],
  STUDENT: ['enrollment.self', 'attendance.self', 'results.self', 'invoices.self', 'cases.submit'],
  STAFF: [],
} as const;

export function capabilities(role: Role, locked: boolean, grants: readonly StaffGrant[]) {
  const self = ['profile.self', 'password.change'];
  if (locked) return self;
  return [
    ...self,
    'dashboard.view',
    'notifications.self',
    ...tools[role],
    ...(role === 'STAFF' ? grants : []),
  ];
}
