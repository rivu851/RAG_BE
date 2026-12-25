import {
  TenantRepository,
  GlobalRepository,
  assertSafePipeline,
} from '../../src/repositories/base.repository.js';
import { createTenantContext } from '../../src/utils/tenantContext.js';
import { createFakeModel, WS, WS2 } from '../fixtures/helpers.js';

const A = createTenantContext({ workspaceId: WS });
const seed = () =>
  createFakeModel([
    { _id: 'a1', workspaceId: WS, name: 'alpha-1', status: 'x' },
    { _id: 'a2', workspaceId: WS, name: 'alpha-2', status: 'y' },
    { _id: 'b1', workspaceId: WS2, name: 'beta-1', status: 'x' },
  ]);

describe('tenant isolation', () => {
  test("reads only return the trusted tenant's documents", async () => {
    const repo = new TenantRepository(seed(), A);
    expect((await repo.find({})).map((d) => d._id).sort()).toEqual(['a1', 'a2']);
    expect(await repo.findOne({ _id: 'b1' })).toBeNull(); // another tenant's id is simply not found
    expect(await repo.count({})).toBe(2);
  });

  test('caller filters can never widen the tenant scope ($or / $ne / $in tricks)', async () => {
    const repo = new TenantRepository(seed(), A);
    expect(await repo.find({ $or: [{ name: 'beta-1' }, { name: 'alpha-1' }] })).toHaveLength(1);
    expect(await repo.find({ status: { $ne: 'zzz' } })).toHaveLength(2);
    expect(await repo.find({ _id: { $in: ['a1', 'b1'] } })).toHaveLength(1);
    expect(await repo.find({ $nor: [{ name: 'alpha-1' }] })).toHaveLength(1);
  });

  test('a caller-supplied workspaceId is rejected, not trusted (filters, nested operators, inserts)', async () => {
    const repo = new TenantRepository(seed(), A);
    for (const f of [
      { workspaceId: WS2 },
      { workspaceId: { $in: [WS, WS2] } },
      { $or: [{ workspaceId: WS2 }] },
      { $and: [{ x: 1 }, { workspaceId: WS2 }] },
      { 'workspaceId.x': 1 },
    ]) {
      expect(() => repo.find(f)).toThrow(expect.objectContaining({ code: 'TENANT_VIOLATION' }));
    }
    await expect(repo.create({ name: 'x', workspaceId: WS2 })).rejects.toMatchObject({
      code: 'TENANT_VIOLATION',
    });
  });

  test('inserts receive the trusted workspaceId', async () => {
    const model = seed();
    const repo = new TenantRepository(model, A);
    const created = await repo.create({ name: 'new' });
    expect(String(created.workspaceId)).toBe(WS);
    expect(String(model.calls.find((c) => c[0] === 'create')[1].workspaceId)).toBe(WS);
  });

  test("updates and deletes cannot touch another tenant's documents", async () => {
    const model = seed();
    const repo = new TenantRepository(model, A);
    expect(await repo.updateOne({ _id: 'b1' }, { $set: { name: 'hacked' } })).toBeNull();
    expect(model.docs.find((d) => d._id === 'b1').name).toBe('beta-1');
    expect(await repo.deleteOne({ _id: 'b1' })).toBe(false);
    expect(model.docs).toHaveLength(3);
    expect(await repo.deleteOne({ _id: 'a2' })).toBe(true);
  });

  test('updates cannot change workspace ownership or _id (any operator, nested path)', () => {
    const repo = new TenantRepository(seed(), A);
    for (const u of [
      { workspaceId: WS2 },
      { $set: { workspaceId: WS2 } },
      { $unset: { workspaceId: '' } },
      { $set: { 'workspaceId.x': 1 } },
      { $set: { _id: 'zz' } },
      { $inc: { workspaceId: 1 } },
      { $push: { workspaceId: 1 } },
    ]) {
      expect(() => repo.updateOne({ _id: 'a1' }, u)).toThrow(
        expect.objectContaining({ code: 'TENANT_VIOLATION' }),
      );
    }
    expect(() => repo.updateOne({ _id: 'a1' }, { $set: { name: 'ok' } })).not.toThrow();
  });

  test('upsert and replacement-style updates are impossible', () => {
    const model = seed();
    const repo = new TenantRepository(model, A);
    repo.updateOne({ _id: 'a1' }, { name: 'plain' }, { upsert: true });
    expect(model.calls.at(-1)[3].upsert).toBe(false);
    expect(model.calls.at(-1)[2]).toEqual({ $set: { name: 'plain' } });
  });

  test('construction requires a trusted TenantContext', () => {
    expect(() => new TenantRepository(seed(), { workspaceId: WS })).toThrow();
    expect(() => new TenantRepository(seed(), undefined)).toThrow();
    expect(() => new TenantRepository(seed(), JSON.parse(JSON.stringify(A)))).toThrow();
  });
});

describe('MongoDB operator injection', () => {
  const repo = () => new TenantRepository(seed(), A);
  test.each([
    { $where: 'sleep(1000)' },
    { $expr: { $eq: [1, 1] } },
    { name: { $regex: '.*' } },
    { name: { $function: {} } },
    { name: { $where: '1' } },
    { __proto__x: 1, ['__proto__']: { a: 1 } },
    { a$b: 1 },
    { $and: [{ $where: '1' }] },
    { a: { b: { c: { $where: 1 } } } },
  ])('rejects dangerous filter %j', (filter) => {
    if (Object.prototype.hasOwnProperty.call(filter, '__proto__x')) return; // placeholder row, covered by JSON.parse case below
    expect(() => repo().find(filter)).toThrow(expect.objectContaining({ code: 'INJECTION_REJECTED' }));
  });
  test('rejects a JSON-parsed __proto__ key', () => {
    expect(() => repo().find(JSON.parse('{"__proto__": {"x": 1}}'))).toThrow(
      expect.objectContaining({ code: 'INJECTION_REJECTED' }),
    );
  });
  test('rejects dangerous update operators and values', () => {
    for (const u of [
      { $rename: { a: 'b' } },
      { $set: { a: { $where: 1 } } },
      { $set: { $bad: 1 } },
      { $set: 'x' },
      { $set: { a: 1 }, plain: 1 },
      {},
      null,
    ]) {
      expect(() => repo().updateOne({}, u)).toThrow();
    }
  });
  test('rejects dangerous insert documents', async () => {
    for (const d of [{ $set: { a: 1 } }, { 'a.b': 1 }, JSON.parse('{"__proto__": {"x":1}}'), null, 'str'])
      await expect(repo().create(d)).rejects.toThrow();
  });
  test('ids are validated centrally; object-shaped ids are rejected', () => {
    expect(() => repo().findById({ $ne: null })).toThrow(expect.objectContaining({ code: 'INVALID_ID' }));
    expect(() => repo().findById('not-an-id')).toThrow(expect.objectContaining({ code: 'INVALID_ID' }));
  });
  test('GlobalRepository has the same operator hygiene', () => {
    const g = new GlobalRepository(createFakeModel([{ _id: 'u1', email: 'a@b.c' }]));
    expect(() => g.findOne({ email: { $where: '1' } })).toThrow(
      expect.objectContaining({ code: 'INJECTION_REJECTED' }),
    );
    expect(() => g.updateById('65a000000000000000000099', { $set: { _id: 'x' } })).toThrow();
  });
});

describe('aggregation', () => {
  test('the tenant $match is always stage 0 and cannot be bypassed', async () => {
    const model = seed();
    const repo = new TenantRepository(model, A);
    await repo.aggregate([{ $match: { status: 'x' } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
    const sent = model.calls.at(-1)[1];
    expect(Object.keys(sent[0])).toEqual(['$match']);
    expect(String(sent[0].$match.workspaceId)).toBe(WS);
    expect(Object.keys(sent[0].$match)).toEqual(['workspaceId']);
    expect(sent).toHaveLength(3);
  });
  test.each(['$lookup', '$graphLookup', '$unionWith', '$out', '$merge', '$collStats', '$search'])(
    'forbids stage %s',
    (stage) => {
      expect(() => assertSafePipeline([{ [stage]: {} }])).toThrow(
        expect.objectContaining({ code: 'INJECTION_REJECTED' }),
      );
    },
  );
  test('forbids $function/$accumulator/$where nested in stages, bad shapes and workspace overrides', () => {
    expect(() =>
      assertSafePipeline([{ $addFields: { x: { $function: { body: 'x', args: [], lang: 'js' } } } }]),
    ).toThrow();
    expect(() => assertSafePipeline([{ $group: { _id: 1, v: { $accumulator: {} } } }])).toThrow();
    expect(() => assertSafePipeline([{ $match: { $where: '1' } }])).toThrow();
    expect(() => assertSafePipeline([{ $match: { workspaceId: WS2 } }])).toThrow(
      expect.objectContaining({ code: 'TENANT_VIOLATION' }),
    );
    expect(() => assertSafePipeline([{ $match: {}, $limit: 1 }])).toThrow();
    expect(() => assertSafePipeline([])).toThrow();
    expect(() => assertSafePipeline('x')).toThrow();
  });
});
