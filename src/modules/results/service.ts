import 'server-only';
import { mongo, type ClientSession } from 'mongoose';
import { calculateGpa, calculateWeightedScore, lookupGrade, roundHalfUp } from '@/lib/decimal';
import { withTransaction } from '@/lib/db/transaction';
import { AppError, IncompleteMarks } from '@/lib/http/errors';
import { idempotentCreate } from '@/lib/http/idempotency';
import { requireTeacher } from '@/modules/assessments/policy';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { editableTerm, lockTerm, offeringTerm } from '@/modules/terms/repo';
import { publication, type PublishRequest, type ReopenRequest, type ResultsSearch } from './dto';
import { requireAdmin, requireResultReader, requireStudent, requireTranscript } from './policy';
import { db, offering, resultTerm } from './repo';

type Command<T> = { actor: Principal; input: T; requestId: string };
export async function publishOfferingResults(
  { actor, input, requestId }: Command<PublishRequest>,
  id: string,
  key: string | null,
) {
  requireTeacher(actor);
  requireTeacher(actor, (await offering(id)).teacherId);
  const attempt = idempotentCreate(
    actor.user._id,
    `/api/v1/offerings/${id}/results/publish`,
    key,
    input,
    publication,
    200,
  );
  const old = await attempt.replay();
  if (old) return old;
  const termId = await offeringTerm(id);
  try {
    return await withTransaction(async (session) => {
      await lockTerm(termId, session);
      const account = await lockIdentity(actor, session);
      if (!account) throw new AppError('UNAUTHENTICATED');
      const section = await offering(id, session);
      requireTeacher({ ...actor, user: account }, section.teacherId);
      const replay = await attempt.replay(session);
      if (replay) return replay;
      const term = await editableTerm(termId, session);
      if (section.status !== 'PUBLISHED') throw new AppError('CONFLICT');
      const plan = await db.plans.findOne({ offeringId: id }).session(session);
      if (!plan) throw new AppError('CONFLICT', 'An assessment plan is required.');
      if (plan.version !== input.version) throw new AppError('STALE_VERSION');
      if (plan.status === 'PUBLISHED')
        throw new AppError('CONFLICT', 'The results are already published.');
      const enrollments = await db.enrollments
        .find({ offeringId: id, status: 'ENROLLED' })
        .session(session)
        .lean();
      if (!enrollments.length || !plan.items.length)
        throw new AppError('CONFLICT', 'An active roster and assessment plan are required.');
      const marks = await db.marks
        .find({ offeringId: id, enrollmentId: { $in: enrollments.map((e) => e._id) } })
        .session(session)
        .lean();
      const byCell = new Map(
        marks.map((m) => [`${String(m.enrollmentId)}:${m.itemKey}`, m.score.toString()]),
      );
      const incompleteCount = enrollments.filter((e) =>
        plan.items.some((i) => !byCell.has(`${String(e._id)}:${i.key}`)),
      ).length;
      if (incompleteCount) throw new IncompleteMarks(incompleteCount);
      const policy = await db.policies.findById(term.policyId).session(session).lean();
      if (!policy) throw new AppError('INTERNAL_ERROR');
      const bands = policy.bands.map((b) => ({
        min: b.min.toString(),
        letter: b.letter,
        points: b.points.toString(),
      }));
      const publicationNo = plan.publicationNo + 1;
      const now = new Date();
      await db.results.updateMany(
        { offeringId: id, current: true },
        { $set: { current: false } },
        { session },
      );
      for (const enrollment of enrollments) {
        const items = plan.items.map((i) => ({
          key: i.key,
          group: i.group,
          name: i.name,
          maximum: i.maximum.toString(),
          weight: i.weight.toString(),
          score: byCell.get(`${String(enrollment._id)}:${i.key}`) ?? '',
        }));
        const total = calculateWeightedScore(
          items.map((i) => ({ score: i.score, max: i.maximum, weight: i.weight })),
        );
        const grade = lookupGrade(total, bands);
        const result = await new db.results({
          enrollmentId: enrollment._id,
          offeringId: section._id,
          studentId: enrollment.studentId,
          termId: term._id,
          publicationNo,
          items,
          total: roundHalfUp(total),
          letter: grade.letter,
          points: roundHalfUp(grade.points),
          credits: section.credits,
          policyId: term.policyId,
          publishedAt: now,
          current: true,
        }).save({ session });
        await new db.outbox({
          eventKey: `results-published:${String(enrollment._id)}:${String(publicationNo)}`,
          kind: 'RESULTS_PUBLISHED',
          resourceId: result._id,
          recipientIds: [enrollment.studentId],
          state: 'PENDING',
          attempts: 0,
          nextRunAt: now,
        }).save({ session });
      }
      plan.status = 'PUBLISHED';
      plan.publicationNo = publicationNo;
      plan.version += 1;
      plan.set('reopenReason', undefined);
      await plan.save({ session });
      await new db.audit({
        actorId: actor.user._id,
        requestId,
        entity: 'plans',
        entityId: plan._id,
        action: 'results.publish',
        sanitizedDiff: { offeringId: id, publicationNo, count: enrollments.length },
      }).save({ session });
      return attempt.save(
        {
          id: String(plan._id),
          offeringId: id,
          publicationNo,
          version: plan.version,
          count: enrollments.length,
        },
        requestId,
        session,
      );
    });
  } catch (error) {
    if (
      error instanceof mongo.MongoError &&
      (error.hasErrorLabel('UnknownTransactionCommitResult') ||
        (error instanceof mongo.MongoServerError && error.code === 11000))
    ) {
      const saved = await attempt.replay();
      if (saved) return saved;
    }
    throw error;
  }
}
export async function reopenResultPublication(
  { actor, input, requestId }: Command<ReopenRequest>,
  id: string,
) {
  requireAdmin(actor);
  const termId = await resultTerm(id);
  return withTransaction(async (session) => {
    await lockTerm(termId, session);
    const account = await lockIdentity(actor, session);
    if (!account) throw new AppError('UNAUTHENTICATED');
    requireAdmin({ ...actor, user: account });
    await editableTerm(termId, session);
    const result = await db.results.findById(id).session(session).lean();
    if (!result || !result.current) throw new AppError('NOT_FOUND');
    const plan = await db.plans.findOne({ offeringId: result.offeringId }).session(session);
    if (!plan || plan.status !== 'PUBLISHED')
      throw new AppError('CONFLICT', 'This publication is not available to reopen.');
    plan.status = 'LOCKED';
    plan.reopenReason = input.reason;
    plan.version += 1;
    await plan.save({ session });
    await new db.audit({
      actorId: actor.user._id,
      requestId,
      entity: 'plans',
      entityId: plan._id,
      action: 'results.reopen',
      reason: input.reason,
      sanitizedDiff: { offeringId: String(result.offeringId), publicationNo: plan.publicationNo },
    }).save({ session });
    return {
      id: String(plan._id),
      offeringId: String(result.offeringId),
      status: plan.status,
      version: plan.version,
      publicationNo: plan.publicationNo,
      reopenReason: input.reason,
    };
  });
}
async function rows(
  query: ResultsSearch,
  teacherId?: string,
  ownerId?: string,
  session: ClientSession | null = null,
) {
  const sections = await db.offerings
    .find({
      ...(teacherId && { teacherId }),
      ...(query.termId && { termId: query.termId }),
      ...(query.offeringId && { _id: query.offeringId }),
    })
    .session(session)
    .lean();
  const sectionMap = new Map(sections.map((s) => [String(s._id), s]));
  const studentFilter = ownerId ?? query.studentId;
  const enrollments = await db.enrollments
    .find({
      status: 'ENROLLED',
      offeringId: { $in: sections.map((s) => s._id) },
      ...(studentFilter && { studentId: studentFilter }),
    })
    .session(session)
    .lean();
  const results = await db.results
    .find({
      current: true,
      ...(studentFilter && { studentId: studentFilter }),
      enrollmentId: { $in: enrollments.map((e) => e._id) },
      offeringId: { $in: sections.map((s) => s._id) },
    })
    .sort({ publishedAt: -1, _id: 1 })
    .session(session)
    .lean();
  const courses = await db.courses
    .find({ _id: { $in: sections.map((s) => s.courseId) } }, 'code title')
    .session(session)
    .lean();
  const terms = await db.terms
    .find({ _id: { $in: sections.map((s) => s.termId) } }, 'code startDate')
    .session(session)
    .lean();
  const users = ownerId
    ? []
    : await db.users
        .find({ _id: { $in: results.map((r) => r.studentId) } }, 'fullName rollOrEmpId')
        .session(session)
        .lean();
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));
  const termMap = new Map(terms.map((t) => [String(t._id), t]));
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  return results.flatMap((r) => {
    const section = sectionMap.get(String(r.offeringId));
    const course = section && courseMap.get(String(section.courseId));
    const term = termMap.get(String(r.termId));
    if (!section || !course || !term) return [];
    const user = userMap.get(String(r.studentId));
    return [
      {
        id: String(r._id),
        enrollmentId: String(r.enrollmentId),
        offeringId: String(r.offeringId),
        studentId: String(r.studentId),
        termId: String(r.termId),
        termCode: term.code,
        termStart: term.startDate,
        courseCode: course.code,
        courseTitle: course.title,
        section: section.section,
        ...(user && { fullName: user.fullName, rollOrEmpId: user.rollOrEmpId }),
        publicationNo: r.publicationNo,
        credits: r.credits,
        total: roundHalfUp(r.total.toString()),
        letter: r.letter,
        points: roundHalfUp(r.points.toString()),
        publishedAt: r.publishedAt.toISOString(),
        items: r.items.map((i) => ({
          key: i.key,
          name: i.name,
          group: i.group,
          maximum: roundHalfUp(i.maximum.toString()),
          weight: roundHalfUp(i.weight.toString()),
          score: roundHalfUp(i.score.toString()),
        })),
      },
    ];
  });
}
export async function listPublishedResults(actor: Principal, query: ResultsSearch) {
  requireResultReader(actor);
  if (actor.user.role === 'TEACHER' && query.offeringId)
    requireTeacher(actor, (await offering(query.offeringId)).teacherId);
  const all = await rows(query, actor.user.role === 'TEACHER' ? String(actor.user._id) : undefined);
  return {
    data: all.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    total: all.length,
  };
}
export async function getMyResults(actor: Principal, query: ResultsSearch) {
  requireStudent(actor);
  const all = await rows(query, undefined, String(actor.user._id));
  return {
    data: all.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    total: all.length,
  };
}
export async function getStudentTranscript(actor: Principal, studentId: string) {
  requireTranscript(actor, studentId);
  return withTransaction(async (session) => {
    const student = await db.users
      .findOne({ _id: studentId, role: 'STUDENT' }, 'fullName rollOrEmpId')
      .session(session)
      .lean();
    if (!student) throw new AppError('NOT_FOUND');
    const enrollments = await db.enrollments
      .find({ studentId, status: 'ENROLLED' })
      .session(session)
      .lean();
    const terms = await db.terms
      .find({ _id: { $in: enrollments.map((e) => e.termId) } })
      .sort({ startDate: 1, _id: 1 })
      .session(session)
      .lean();
    const results = await rows({ page: 1, pageSize: 100 }, undefined, studentId, session);
    const enrolled = Map.groupBy(enrollments, (e) => String(e.termId));
    const grouped = Map.groupBy(results, (r) => r.termId);
    const termsData = terms.map((term) => {
      const attempts = grouped.get(String(term._id)) ?? [];
      const released = new Set(attempts.map((r) => r.enrollmentId));
      const provisional = (enrolled.get(String(term._id)) ?? []).some(
        (e) => !released.has(String(e._id)),
      );
      const gpa = calculateGpa(attempts.map((r) => ({ points: r.points, credits: r.credits })));
      return {
        termId: String(term._id),
        termCode: term.code,
        status: provisional ? ('PROVISIONAL' as const) : ('OFFICIAL' as const),
        gpa: gpa ? roundHalfUp(gpa) : '-',
        credits: attempts.reduce((sum, r) => sum + r.credits, 0),
        results: attempts,
      };
    });
    const cgpa = calculateGpa(results.map((r) => ({ points: r.points, credits: r.credits })));
    return {
      studentId,
      fullName: student.fullName,
      rollOrEmpId: student.rollOrEmpId,
      cgpa: cgpa ? roundHalfUp(cgpa) : '-',
      credits: results.reduce((sum, r) => sum + r.credits, 0),
      terms: termsData,
    };
  });
}
