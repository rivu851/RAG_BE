import { ApiError } from '../utils/ApiError.js';
import { ERROR_CODES } from '../constants/errorCodes.js';
import { assertTenantContext } from '../utils/tenantContext.js';
import { toObjectId } from '../utils/ids.js';

/**
 * Repository foundation.
 *
 * TenantRepository  - for tenant-owned collections. Constructed with a branded TenantContext (trusted workspaceId). It
 *   - forces `workspaceId` into EVERY query via $and (caller filters cannot override or widen it)
 *   - rejects any caller-supplied `workspaceId` key (filters, updates, inserts) instead of silently trusting it
 *   - rejects MongoDB operators other than a small allow-list, `$where`/`$expr`/`$function`, and dotted/`__proto__` keys
 *   - forbids updates to workspaceId / _id
 *   - requires aggregation pipelines to start with the injected tenant $match and forbids cross-collection stages
 *
 * GlobalRepository - for global collections (users, ...). Same operator hygiene, no tenant filter; use sparingly and never for
 *   tenant-owned data. Separate class on purpose so the two rule sets cannot be mixed up.
 */

const FILTER_OPS = new Set([
  '$in',
  '$nin',
  '$eq',
  '$ne',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$exists',
  '$and',
  '$or',
  '$nor',
  '$not',
]);
const UPDATE_OPS = new Set([
  '$set',
  '$unset',
  '$inc',
  '$push',
  '$pull',
  '$addToSet',
  '$min',
  '$max',
  '$currentDate',
]);
const FORBIDDEN_STAGES = new Set([
  '$lookup',
  '$graphLookup',
  '$unionWith',
  '$out',
  '$merge',
  '$function',
  '$accumulator',
  '$collStats',
  '$indexStats',
  '$currentOp',
  '$listSessions',
  '$search',
  '$searchMeta',
  '$vectorSearch',
  '$documents',
  '$changeStream',
]);
const PROTECTED_FIELDS = new Set(['workspaceId', '_id']);
const MAX_DEPTH = 10;

const violation = (message, code = ERROR_CODES.TENANT_VIOLATION) => new ApiError(400, code, message);
const injection = (message) => new ApiError(400, ERROR_CODES.INJECTION_REJECTED, message);

function isPlainObject(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Deeply validates a caller-supplied filter. Values that are ObjectIds/Dates/primitives pass; unknown operators are rejected. */
export function assertSafeFilter(filter, { allowWorkspaceKey = false, depth = 0 } = {}) {
  if (depth > MAX_DEPTH) throw injection('Filter too deeply nested');
  if (Array.isArray(filter)) {
    filter.forEach((f) => assertSafeFilter(f, { allowWorkspaceKey, depth: depth + 1 }));
    return;
  }
  if (!isPlainObject(filter)) return; // primitives, ObjectId, Date, RegExp literals created by trusted code
  for (const [key, value] of Object.entries(filter)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype')
      throw injection('Illegal key in filter');
    if (key.startsWith('$')) {
      if (!FILTER_OPS.has(key)) throw injection(`Operator ${key} is not allowed`);
    } else if (!allowWorkspaceKey && (key === 'workspaceId' || key.startsWith('workspaceId.'))) {
      throw violation(
        'workspaceId cannot be supplied by callers; it is injected from the trusted tenant context',
      );
    } else if (key.includes('$')) {
      throw injection('Illegal key in filter');
    }
    assertSafeFilter(value, { allowWorkspaceKey, depth: depth + 1 });
  }
}

function collectFieldPaths(obj, out = [], depth = 0) {
  if (depth > MAX_DEPTH) throw injection('Update too deeply nested');
  if (!isPlainObject(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype')
      throw injection('Illegal key in update');
    out.push(k);
    collectFieldPaths(v, out, depth + 1);
  }
  return out;
}

/** Normalizes an update into operator form and rejects ownership changes and unknown operators. */
export function normalizeUpdate(update, { tenantScoped = true } = {}) {
  if (!isPlainObject(update) || Object.keys(update).length === 0)
    throw violation('Update must be a non-empty object', ERROR_CODES.BAD_REQUEST);
  const keys = Object.keys(update);
  const hasOps = keys.some((k) => k.startsWith('$'));
  if (hasOps && !keys.every((k) => k.startsWith('$')))
    throw injection('Cannot mix operators and fields in an update');
  const doc = hasOps ? update : { $set: update };
  for (const [op, body] of Object.entries(doc)) {
    if (!UPDATE_OPS.has(op)) throw injection(`Update operator ${op} is not allowed`);
    if (!isPlainObject(body)) throw injection(`${op} must be an object`);
    for (const field of Object.keys(body)) {
      if (field.startsWith('$')) throw injection('Illegal key in update');
      const root = field.split('.')[0];
      if (PROTECTED_FIELDS.has(root) && (tenantScoped || root === '_id'))
        throw violation(`Field ${root} cannot be modified`);
    }
    // nested operator keys inside values (e.g. {$set:{a:{$where:..}}})
    for (const p of collectFieldPaths(body)) {
      if (p.startsWith('$')) throw injection('Illegal key in update value');
    }
  }
  return doc;
}

export function assertSafePipeline(pipeline) {
  if (!Array.isArray(pipeline) || pipeline.length === 0 || pipeline.length > 30)
    throw injection('Invalid aggregation pipeline');
  for (const stage of pipeline) {
    if (!isPlainObject(stage) || Object.keys(stage).length !== 1)
      throw injection('Invalid aggregation stage');
    const [name] = Object.keys(stage);
    if (!name.startsWith('$') || FORBIDDEN_STAGES.has(name))
      throw injection(`Aggregation stage ${name} is not allowed`);
    if (name === '$match') assertSafeFilter(stage.$match);
    const serialized = JSON.stringify(stage);
    if (
      /"\$(where|function|accumulator|expr)"/.test(serialized) ||
      /"\$(lookup|unionWith|merge|out)"/.test(serialized)
    )
      throw injection('Aggregation contains a forbidden operator');
  }
}

class BaseRepository {
  constructor(model) {
    if (!model) throw new Error('A mongoose model is required');
    this.model = model;
  }
  idFilter(id) {
    return { _id: toObjectId(id) };
  }
}

export class TenantRepository extends BaseRepository {
  constructor(model, tenantContext) {
    super(model);
    this.tenant = assertTenantContext(tenantContext);
    this.workspaceId = this.tenant.workspaceId;
  }

  scope(filter = {}) {
    assertSafeFilter(filter);
    return { $and: [filter, { workspaceId: this.workspaceId }] };
  }

  find(filter = {}, { limit = 50, skip = 0, sort, select } = {}) {
    let q = this.model
      .find(this.scope(filter))
      .limit(Math.min(Math.max(limit, 1), 200))
      .skip(Math.max(skip, 0));
    if (sort) q = q.sort(sort);
    if (select) q = q.select(select);
    return q.lean();
  }
  findOne(filter = {}) {
    return this.model.findOne(this.scope(filter)).lean();
  }
  findById(id) {
    return this.findOne(this.idFilter(id));
  }
  count(filter = {}) {
    return this.model.countDocuments(this.scope(filter));
  }

  async create(doc) {
    if (!isPlainObject(doc)) throw injection('Document must be a plain object');
    collectFieldPaths(doc); // __proto__ guard
    if (Object.keys(doc).some((k) => k.startsWith('$') || k.includes('.')))
      throw injection('Illegal key in document');
    if ('workspaceId' in doc)
      throw violation(
        'workspaceId cannot be supplied by callers; it is injected from the trusted tenant context',
      );
    const created = await this.model.create({ ...doc, workspaceId: this.workspaceId });
    return created.toObject ? created.toObject() : created;
  }

  updateOne(filter, update, options = {}) {
    return this.model
      .findOneAndUpdate(this.scope(filter), normalizeUpdate(update), {
        new: true,
        runValidators: true,
        ...options,
        upsert: false,
      })
      .lean();
  }
  updateById(id, update, options) {
    return this.updateOne(this.idFilter(id), update, options);
  }

  async deleteOne(filter) {
    const r = await this.model.deleteOne(this.scope(filter));
    return r.deletedCount === 1;
  }
  deleteById(id) {
    return this.deleteOne(this.idFilter(id));
  }
  async deleteMany(filter) {
    const r = await this.model.deleteMany(this.scope(filter));
    return r.deletedCount;
  }

  /** The tenant $match is ALWAYS stage 0 and is injected here; cross-collection stages are forbidden. */
  aggregate(pipeline) {
    assertSafePipeline(pipeline);
    return this.model.aggregate([{ $match: { workspaceId: this.workspaceId } }, ...pipeline]);
  }
}

export class GlobalRepository extends BaseRepository {
  find(filter = {}, { limit = 50, skip = 0, sort, select } = {}) {
    assertSafeFilter(filter, { allowWorkspaceKey: true });
    let q = this.model
      .find(filter)
      .limit(Math.min(Math.max(limit, 1), 200))
      .skip(Math.max(skip, 0));
    if (sort) q = q.sort(sort);
    if (select) q = q.select(select);
    return q.lean();
  }
  findOne(filter = {}) {
    assertSafeFilter(filter, { allowWorkspaceKey: true });
    return this.model.findOne(filter).lean();
  }
  findById(id) {
    return this.findOne(this.idFilter(id));
  }
  async create(doc) {
    if (!isPlainObject(doc)) throw injection('Document must be a plain object');
    if (Object.keys(doc).some((k) => k.startsWith('$') || k.includes('.')))
      throw injection('Illegal key in document');
    const created = await this.model.create(doc);
    return created.toObject ? created.toObject() : created;
  }
  updateById(id, update, options = {}) {
    return this.model
      .findOneAndUpdate(this.idFilter(id), normalizeUpdate(update, { tenantScoped: false }), {
        new: true,
        runValidators: true,
        ...options,
        upsert: false,
      })
      .lean();
  }
}
