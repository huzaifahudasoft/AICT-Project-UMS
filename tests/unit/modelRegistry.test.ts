import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { collectionsByOwner } from '@/lib/db';
import { getOrCreateModel } from '@/lib/db/baseSchema';
import { collectionNames, modelRegistry, models } from '@/lib/db/modelRegistry';

const id = new Types.ObjectId();
const date = '2026-12-14';
const { StrictModeError, ValidationError } = mongoose.Error;

describe('model registry', () => {
  it('binds exactly the 35 SDD collections and reuses models across reloads', () => {
    const expected = Object.values(collectionsByOwner).flat().sort();
    expect(modelRegistry).toHaveLength(35);
    expect(collectionNames.toSorted()).toEqual(expected);
    expect(modelRegistry.map(({ model }) => model.collection.name).sort()).toEqual(expected);
    for (const { collectionName, model } of modelRegistry) {
      const { schema } = model;
      expect(model).toBe(models[collectionName]);
      expect(schema.get('collection')).toBe(collectionName);
      expect(schema.get('autoIndex')).toBe(false);
      expect(schema.get('strict')).toBe('throw');
      expect(schema.get('versionKey')).toBe(false);
      if (collectionName === 'qaAnswers') continue;
      expect(schema.get('timestamps')).toBe(true);
      expect(schema.paths).toMatchObject({
        _id: { instance: 'ObjectId' },
        createdAt: { instance: 'Date' },
        updatedAt: { instance: 'Date' },
        version: { instance: 'Number' },
      });
    }
    expect(getOrCreateModel(models.users.schema.clone())).toBe(models.users);
  });

  it('exposes named indexes with the specified key order, partial filters and TTLs', () => {
    const names = new Set<string>();
    const partial: Record<string, unknown> = {};
    const ttl: Record<string, number> = {};
    for (const { collectionName, model, expectedIndexNames } of modelRegistry) {
      const declared = model.schema.indexes().map(([keys, options]) => {
        const fields = Object.keys(keys);
        for (const field of fields) expect(model.schema.paths).toHaveProperty(field);
        const name = `${options.unique ? 'uq' : 'idx'}_${collectionName}_${fields.join('_')}`;
        expect(options.name).toBe(name);
        expect(names.has(name)).toBe(false);
        names.add(name);
        if (options.partialFilterExpression) partial[name] = options.partialFilterExpression;
        if (options.expireAfterSeconds !== undefined) ttl[name] = options.expireAfterSeconds;
        return name;
      });
      expect(expectedIndexNames).toEqual(declared);
    }
    expect(names.size).toBe(61);
    expect([...names].filter((name) => name.startsWith('uq_'))).toHaveLength(35);
    expect(partial).toEqual({
      uq_terms_status: { status: 'ACTIVE' },
      uq_results_enrollmentId: { current: true },
      uq_invoices_voucherNo: { voucherNo: { $type: 'string' } },
      uq_invoices_studentId_termId: { live: true },
    });
    expect(ttl).toEqual({ idx_sessions_expiresAt: 0, idx_idempotency_expiresAt: 0 });
  });

  it('rejects unknown insert and update paths, and validates the initial version', async () => {
    const department = { code: ' cs ', name: 'Computing', status: 'ACTIVE' };
    expect(() => new models.departments({ ...department, unknown: 1 })).toThrow(StrictModeError);
    await expect(
      models.departments.updateOne({}, { $set: { unexpected: 1 } }).exec(),
    ).rejects.toThrow(StrictModeError);
    expect(new models.departments(department)).toMatchObject({ code: 'CS', version: 1 });
    for (const version of [0, 1.5]) {
      await expect(new models.departments({ ...department, version }).validate()).rejects.toThrow(
        ValidationError,
      );
    }
  });
});

describe('domain fields', () => {
  it('normalizes identity and requires a program and semester for students', async () => {
    const user = {
      fullName: 'Test User',
      email: ' User@Example.Test ',
      rollOrEmpId: ' std-001 ',
      passwordHash: 'fixture',
      status: 'ACTIVE',
      mustChangePassword: true,
      theme: 'SYSTEM',
      authVersion: 1,
    };
    await new models.users({ ...user, role: 'TEACHER' }).validate();
    const student = new models.users({ ...user, role: 'STUDENT' });
    await expect(student.validate()).rejects.toMatchObject({
      errors: { programId: {}, semesterNo: {} },
    });
    student.programId = id;
    student.semesterNo = 1;
    await student.validate();
    expect(student.email).toBe('user@example.test');
    expect(student.rollOrEmpId).toBe('STD-001');
  });

  it('permits an empty staff grant set, but not duplicates or unknown grants', async () => {
    const grant = { staffId: id, departmentId: id, grantedBy: id, reason: 'Registrar' };
    await new models.staffGrants({ ...grant, grants: [] }).validate();
    for (const grants of [['notices.draft', 'notices.draft'], ['finance.reverse']]) {
      await expect(new models.staffGrants({ ...grant, grants }).validate()).rejects.toThrow(
        ValidationError,
      );
    }
  });

  it('keeps scores as Decimal128 and fees as positive safe integer paisa', async () => {
    const mark = new models.marks({
      offeringId: id,
      enrollmentId: id,
      itemKey: 'quiz-1',
      score: '8.05',
      markedBy: id,
    });
    await mark.validate();
    expect(mark.score).toBeInstanceOf(Types.Decimal128);
    expect(mark.score.toString()).toBe('8.05');
    for (const amountMinor of [0, 1.25, Number.MAX_SAFE_INTEGER + 1]) {
      const receipt = new models.receipts({
        invoiceId: id,
        reference: 'bank-slip',
        amountMinor,
        paidOn: date,
        postedBy: id,
        sequence: 1,
      });
      await expect(receipt.validate()).rejects.toMatchObject({ errors: { amountMinor: {} } });
    }
  });
});

describe('confidential answers', () => {
  const data = { formId: id, ratings: [{ key: 'clarity', value: 5 }] };

  it('stores just a random UUIDv4, form and ratings, with no timestamp or embedded IDs', async () => {
    const answer = new models.qaAnswers(data);
    await answer.validate();
    expect(answer._id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(new models.qaAnswers(data)._id).not.toBe(answer._id);
    expect(models.qaAnswers.schema.get('timestamps')).toBe(false);
    expect(Object.keys(models.qaAnswers.schema.paths).sort()).toEqual(['_id', 'formId', 'ratings']);
    expect(answer.toObject()).toEqual({ _id: answer._id, ...data });
  });

  it('rejects respondent links and nested metadata rather than silently stripping them', async () => {
    for (const field of ['studentId', 'actorId', 'participationId', 'createdAt', 'updatedAt']) {
      expect(() => new models.qaAnswers({ ...data, [field]: id })).toThrow(StrictModeError);
    }
    const linked = new models.qaAnswers({
      formId: id,
      ratings: [{ key: 'clarity', value: 4, studentId: id }],
    });
    await expect(linked.validate()).rejects.toThrow(ValidationError);
  });
});

describe('schedule validation', () => {
  const slot = {
    offeringId: id,
    termId: id,
    roomId: id,
    authorId: id,
    status: 'DRAFT',
    startMin: 540,
    endMin: 600,
    effectiveFrom: date,
    effectiveTo: '2026-12-31',
  };

  it('requires exactly a weekday for classes or a local date for exams', async () => {
    await new models.slots({ ...slot, kind: 'CLASS', weekday: 1 }).validate();
    await new models.slots({ ...slot, kind: 'MIDTERM', date }).validate();
    for (const fields of [
      { kind: 'CLASS', date },
      { kind: 'CLASS', date, weekday: 1 },
      { kind: 'CLASS' },
      { kind: 'MIDTERM', weekday: 1 },
      { kind: 'FINAL', weekday: 1, date },
      { kind: 'FINAL' },
    ]) {
      await expect(new models.slots({ ...slot, ...fields }).validate()).rejects.toMatchObject({
        errors: { kind: {} },
      });
    }
  });

  it('rejects invalid local days, minute bounds and overnight classes', async () => {
    for (const fields of [
      { weekday: 0 },
      { endMin: 540 },
      { endMin: 30 },
      { endMin: 1440 },
      { effectiveTo: '2026-02-29' },
    ]) {
      const invalid = new models.slots({ ...slot, kind: 'CLASS', weekday: 1, ...fields });
      await expect(invalid.validate()).rejects.toThrow(ValidationError);
    }
  });
});

describe('protected history', () => {
  it.each(['receipts', 'caseEvents', 'audit'])(
    'blocks %s deletes before database access',
    async (name) => {
      const model = mongoose.model<Record<string, unknown>>(name);
      const blocked = /deletion forbidden|append-only/;
      await expect(model.deleteOne({}).exec()).rejects.toThrow(blocked);
      await expect(model.deleteMany({}).exec()).rejects.toThrow(blocked);
      await expect(model.findByIdAndDelete(id).exec()).rejects.toThrow(blocked);
      await expect(new model().deleteOne().exec()).rejects.toThrow(blocked);
      await expect(model.bulkWrite([{ deleteOne: { filter: {} } }])).rejects.toThrow(blocked);
    },
  );

  it.each(['caseEvents', 'audit'])('keeps %s append-only across update APIs', async (name) => {
    const model = mongoose.model<Record<string, unknown>>(name);
    const update = { $set: { version: 2 } };
    await expect(model.updateOne({}, update).exec()).rejects.toThrow('append-only');
    await expect(model.updateMany({}, update).exec()).rejects.toThrow('append-only');
    await expect(model.findOneAndUpdate({}, update).exec()).rejects.toThrow('append-only');
    await expect(model.replaceOne({}, {}).exec()).rejects.toThrow('append-only');
    await expect(model.bulkWrite([{ updateOne: { filter: {}, update } }])).rejects.toThrow(
      'append-only',
    );
    await expect(model.hydrate({ _id: id }).save({ validateBeforeSave: false })).rejects.toThrow(
      'append-only',
    );
  });
});
