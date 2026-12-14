import { createHash } from 'node:crypto';
import { Types, type ClientSession, type mongo } from 'mongoose';
import type { Role } from '@/lib/auth';
import type { ServerEnv } from '@/lib/config/env';
import { calculateWeightedScore, lookupGrade } from '@/lib/decimal';
import { campusTimeZone, campusToUtc, isoWeekday, parseCampusDate, utcToCampus } from '@/lib/time';
import type { CollectionName, DocumentId } from './index';
import { models } from './modelRegistry';
import { insertOnly } from './operations';

export type Account = {
  _id: DocumentId;
  fullName: string;
  email: string;
  rollOrEmpId: string;
  role: Role;
  departmentId?: DocumentId;
  programId?: DocumentId;
  semesterNo?: number;
  mustChangePassword: boolean;
};

function id(key: string) {
  return new Types.ObjectId(
    createHash('sha256').update(`campus-atlas:demo:${key}`).digest().subarray(0, 12),
  );
}

const cs = 'CS';
const ee = 'EE';
const current = 'SPRING-2026';
const prior = 'FALL-2025';
const ali = 'teacher.ali';
const sara = 'teacher.sara';
const registrar = 'staff.registrar';
const finance = 'staff.finance';
const names = {
  [ali]: 'Ali Raza',
  [sara]: 'Sara Noor',
  [registrar]: 'Nadia Ahmed',
  [finance]: 'Farah Khan',
  student01: 'Zoya Karim',
  student02: 'Ibrahim Aziz',
  student03: 'Amal Asif',
  student04: 'Haris Zahid',
  student05: 'Nawal Javed',
  student06: 'Sami Rizvi',
  student07: 'Sana Tariq',
  student08: 'Rayan Jamil',
  student09: 'Iman Farooq',
  student10: 'Areeb Nadeem',
  student11: 'Lina Hamid',
  student12: 'Omar Qadir',
  firstlogin: 'Alina Kamal',
};
const students = Object.keys(names).filter((login) => login.startsWith('student'));
const priorRoster = students.slice(0, 5);
const lastSeatRoster = students.slice(0, 9);
const department = (login: string) =>
  ['student11', 'student12', sara, finance].includes(login) ? ee : cs;

export function demoPassword(env: ServerEnv) {
  if (env.DEMO_MODE && env.APP_ENV !== 'production')
    return process.env.DEMO_DEFAULT_PASSWORD || 'Campus@2026';
}

export function demoAccounts(): Account[] {
  return Object.entries(names).map(([login, fullName]) => {
    const dept = department(login);
    const role = login.startsWith('teacher.')
      ? 'TEACHER'
      : login.startsWith('staff.')
        ? 'STAFF'
        : 'STUDENT';
    return {
      _id: id(login),
      fullName,
      email: `${login}@example.test`,
      rollOrEmpId: login.toUpperCase(),
      role,
      departmentId: id(dept),
      mustChangePassword: login === 'firstlogin',
      ...(role === 'STUDENT' && { programId: id(`BS${dept}`), semesterNo: 2 }),
    };
  });
}

type Add = (
  collection: Exclude<CollectionName, 'qaAnswers'>,
  key: string,
  fields: Record<string, unknown>,
) => Promise<boolean>;
type Calendar = { day: (offset: number) => string; at: (offset: number, minutes?: number) => Date };

export async function seedDemo(
  db: mongo.Db,
  session: ClientSession,
  admin: DocumentId,
  policyId: DocumentId,
) {
  const add: Add = (collection, key, fields) => {
    const _id = id(key);
    return insertOnly(db, session, collection, { _id }, { _id, ...fields });
  };
  const term = await models.terms.findById(id(current), 'createdAt', { session }).lean();
  const anchor = parseCampusDate(utcToCampus(term?.createdAt ?? new Date()).date);
  const day = (days: number) => anchor.add({ days }).toString();
  const at = (offset: number, minutes = 480) => campusToUtc(day(offset), minutes);
  const calendar = { day, at };

  for (const [code, name] of [
    [cs, 'Computer Science'],
    [ee, 'Electrical Engineering'],
  ] as const) {
    await add('departments', code, { code, name, status: 'ACTIVE' });
    await add('programs', `BS${code}`, {
      departmentId: id(code),
      code: `BS${code}`,
      name: `BS ${name}`,
      totalSemesters: 8,
      status: 'ACTIVE',
    });
  }
  for (const [code, capacity] of [
    ['C-12', 50],
    ['LAB-01', 30],
    ['AUD-A', 120],
  ] as const) {
    await add('rooms', code, { code, building: 'Main Campus', capacity, status: 'ACTIVE' });
  }
  for (const [staff, grants] of [
    [registrar, ['registry.read', 'calendar.draft', 'cases.triage']],
    [finance, ['finance.draft', 'finance.post']],
  ] as const) {
    await add('staffGrants', `grants:${staff}`, {
      staffId: id(staff),
      departmentId: id(department(staff)),
      grants,
      grantedBy: admin,
      reason: 'Department assignment',
    });
  }
  await add('terms', prior, {
    code: prior,
    startDate: '2025-09-01',
    endDate: '2025-12-31',
    timezone: campusTimeZone,
    policyId,
    status: 'CLOSED',
  });
  await add('terms', current, {
    code: current,
    startDate: day(-56),
    endDate: day(56),
    timezone: campusTimeZone,
    policyId,
    status: 'ACTIVE',
  });
  for (const program of ['BSCS', 'BSEE']) {
    await add('windows', `window:${program}`, {
      termId: id(current),
      programId: id(program),
      opensAt: at(-45),
      closesAt: at(program === 'BSCS' ? 10 : -7),
    });
  }
  await academics(add, calendar, policyId);
  await timetable(add, calendar, admin);
  await services(add, calendar, admin);
  await feedback(add, session);
}

const assessments = ['Quiz', 'Assignment', 'Midterm', 'Final'].map((name, i) => ({
  key: name.toLowerCase(),
  group: name.toUpperCase(),
  name,
  maximum: String(10 * (i + 1)),
  weight: String(10 * (i + 1)),
}));

async function academics(add: Add, { at }: Calendar, policyId: DocumentId) {
  const sections = [
    { code: 'CS101', title: 'Computing Foundations', credits: 3, roster: priorRoster },
    { code: 'CS201', title: 'Data Structures', credits: 3, roster: lastSeatRoster },
    { code: 'CS202', title: 'Programming Lab', credits: 2, roster: ['student01'] },
    { code: 'EE201', title: 'Circuit Analysis', credits: 3, roster: ['student11'] },
    { code: 'CS203', title: 'Discrete Mathematics', credits: 3, roster: [] },
  ];
  for (const { code, title, credits, roster } of sections) {
    const old = code === 'CS101';
    const dept = code.slice(0, 2);
    const departmentId = id(dept);
    const courseId = id(`course:${code}`);
    const offeringId = id(code);
    const termId = id(old ? prior : current);
    const teacherId = id(dept === cs ? ali : sara);
    await add('courses', `course:${code}`, {
      code,
      title,
      departmentId,
      creditHours: credits,
      status: 'ACTIVE',
    });
    await add('offerings', code, {
      courseId,
      programId: id(`BS${dept}`),
      departmentId,
      semesterNo: old ? 1 : 2,
      termId,
      teacherId,
      section: 'A',
      capacity: code === 'CS201' ? 10 : 30,
      occupied: roster.length,
      credits,
      status: old ? 'ARCHIVED' : code === 'CS203' ? 'DRAFT' : 'PUBLISHED',
    });
    const graded = dept === cs && roster.length > 0;
    if (graded)
      await add('plans', `plan:${code}`, {
        offeringId,
        items: assessments,
        status: 'PUBLISHED',
        publicationNo: 1,
      });
    for (const student of roster) {
      const key = `${code}:${student}`;
      const enrollmentId = id(key);
      const studentId = id(student);
      const enrolledAt = old
        ? campusToUtc('2025-09-01', 480)
        : at(key === 'CS201:student01' ? -32 : -40);
      await add('enrollments', key, {
        studentId,
        offeringId,
        termId,
        courseId,
        enrolledAt,
        status: 'ENROLLED',
      });
      if (!graded) continue;
      const scores =
        key === 'CS201:student01'
          ? [8, 18, 21, 32]
          : code === 'CS202'
            ? [9, 18, 27, 36]
            : [7, 14, 21, 30];
      const items = assessments.map((item, i) => ({ ...item, score: String(scores[i]) }));
      for (const { key: itemKey, score } of items) {
        await add('marks', `mark:${key}:${itemKey}`, {
          offeringId,
          enrollmentId,
          itemKey,
          score,
          markedBy: teacherId,
        });
      }
      const total = calculateWeightedScore(
        items.map(({ score, maximum, weight }) => ({ score, max: maximum, weight })),
      );
      const { letter, points } = lookupGrade(total);
      await add('results', `result:${key}`, {
        enrollmentId,
        offeringId,
        studentId,
        termId,
        publicationNo: 1,
        items,
        total: total.toString(),
        letter,
        points,
        credits,
        policyId,
        publishedAt: old ? campusToUtc('2025-12-18', 960) : at(-2),
        current: true,
      });
    }
  }
}

async function timetable(add: Add, { day, at }: Calendar, admin: DocumentId) {
  const common = {
    termId: id(current),
    authorId: admin,
    status: 'PUBLISHED',
  };
  for (const [course, room, startMin] of [
    ['CS201', 'C-12', 540],
    ['CS202', 'LAB-01', 600],
  ] as const) {
    await add('slots', `weekly:${course}`, {
      ...common,
      offeringId: id(course),
      roomId: id(room),
      kind: 'CLASS',
      effectiveFrom: day(-56),
      effectiveTo: day(56),
      weekday: isoWeekday(day(-35)),
      startMin,
      endMin: startMin + 60,
    });
  }
  for (const [kind, offset] of [
    ['MIDTERM', -23],
    ['FINAL', -6],
  ] as const) {
    await add('slots', `exam:${kind}`, {
      ...common,
      offeringId: id('CS201'),
      roomId: id('AUD-A'),
      kind,
      date: day(offset),
      effectiveFrom: day(offset),
      effectiveTo: day(offset),
      startMin: 780,
      endMin: 870,
    });
  }
  for (const offset of [-35, -28, -21, -14, -7]) {
    const key = `meeting:${String(offset)}`;
    await add('meetings', key, {
      offeringId: id('CS201'),
      slotId: id('weekly:CS201'),
      date: day(offset),
      teacherId: id(ali),
      submittedAt: at(offset, 600),
    });
    for (const student of lastSeatRoster) {
      if (student === 'student01' && offset === -35) continue;
      const absent =
        (student === 'student01' && offset === -7) || (student === 'student02' && offset >= -14);
      await add('attendance', `${key}:${student}`, {
        meetingId: id(key),
        enrollmentId: id(`CS201:${student}`),
        status: absent ? 'ABSENT' : 'PRESENT',
      });
    }
  }
  await add('announcements', 'notice:CS201', {
    authorId: id(ali),
    audience: 'OFFERING',
    targetId: id('CS201'),
    status: 'PUBLISHED',
    title: 'Data Structures lab preparation',
    body: 'Bring your linked list exercise to the next session in C-12. We’ll compare solutions in class.',
    publishedAt: at(-1),
    expiresAt: at(7),
  });
  await add('notifications', 'short-attendance', {
    userId: id('student02'),
    eventKey: 'short-attendance:CS201:5',
    kind: 'ATTENDANCE_RISK',
    title: 'Short attendance',
    resourceType: 'enrollment',
    resourceId: id('CS201:student02'),
  });
}

async function services(add: Add, { at, day }: Calendar, admin: DocumentId) {
  const termId = id(current);
  const lines = [{ label: 'Tuition', amountMinor: 5_000_000 }];
  const installments = [
    { key: 'first', dueDate: day(-5), amountMinor: 2_000_000 },
    { key: 'second', dueDate: day(14), amountMinor: 3_000_000 },
  ];
  for (const program of ['BSCS', 'BSEE']) {
    await add('feeTemplates', `fee:${program}`, {
      programId: id(program),
      termId,
      revision: 1,
      lines,
    });
  }
  for (const [student, payments] of [
    ['student11', 0],
    ['student02', 1],
    ['student01', 2],
  ] as const) {
    const dept = department(student);
    const program = `BS${dept}`;
    const key = `invoice:${student}`;
    await add('invoices', key, {
      studentId: id(student),
      termId,
      departmentId: id(dept),
      templateId: id(`fee:${program}`),
      creatorId: admin,
      lines,
      totalMinor: 5_000_000,
      installments,
      voucherNo: `DEMO-${student}`,
      issuedAt: at(-20),
      issuedBy: admin,
      snapshot: {
        institution: 'Campus Atlas',
        student: names[student],
        program,
        term: current,
        issuer: 'Campus Administrator',
        lines,
        installments,
      },
      state: 'ISSUED',
      live: true,
    });
    for (let sequence = 1; sequence <= payments; sequence++) {
      const reference = `DEMO-${student}-${String(sequence)}`;
      await add('receipts', reference, {
        invoiceId: id(key),
        reference,
        amountMinor: 2_500_000,
        paidOn: day(-12 + sequence),
        postedBy: admin,
        sequence,
      });
    }
  }
  await add('cases', 'case', {
    caseNo: 'DEMO-CASE-01',
    studentId: id('student01'),
    departmentId: id(cs),
    type: 'INFO_CORRECTION',
    subject: 'Update postal address',
    details: 'Please update my campus mailing address.',
    changes: { address: 'Residence Hall B, Room 12' },
    status: 'PENDING',
  });
  await add('caseEvents', 'case:pending', {
    caseId: id('case'),
    actorId: id('student01'),
    stage: 'PENDING',
    visibility: 'PUBLIC',
    text: 'Request received.',
  });
}

async function feedback(add: Add, session: ClientSession) {
  const questions = ['Clarity', 'Organization', 'Support'].map((label) => ({
    key: label.toLowerCase(),
    label,
  }));
  const created = await add('qaForms', 'qa', {
    offeringId: id('CS101'),
    opensAt: campusToUtc('2025-12-19', 480),
    closesAt: campusToUtc('2025-12-26', 960),
    questions,
    minimum: 5,
  });
  if (!created) return;
  const formId = id('qa');
  for (const student of priorRoster) {
    await add('qaParticipation', `participation:${student}`, { formId, studentId: id(student) });
  }
  const submissions = [
    [4, 5, 4],
    [5, 4, 5],
    [4, 4, 4],
    [3, 5, 4],
    [5, 5, 5],
  ];
  await models.qaAnswers.insertMany(
    submissions.map((values) => ({
      formId,
      ratings: questions.map(({ key }, i) => ({ key, value: values[i] })),
    })),
    { session },
  );
}
