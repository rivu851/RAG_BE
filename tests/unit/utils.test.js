import { ApiError } from '../../src/utils/ApiError.js';
import { ApiResponse } from '../../src/utils/ApiResponse.js';
import { parsePagination, paginationMeta } from '../../src/utils/pagination.js';
import {
  generateToken,
  timingSafeEqualStrings,
  sha256Hex,
  hashPassword,
  verifyPassword,
} from '../../src/utils/crypto.js';
import { findInjectionKey, sanitizeText, escapeRegex } from '../../src/utils/sanitize.js';
import { isValidObjectId, toObjectId } from '../../src/utils/ids.js';
import { createTenantContext, isTenantContext, assertTenantContext } from '../../src/utils/tenantContext.js';
import { WS } from '../fixtures/helpers.js';

test('ApiResponse success and error envelopes', () => {
  const res = {
    req: { id: 'rid-1' },
    statusCode: 0,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
    getHeader: () => 'x',
  };
  ApiResponse.ok(res, { a: 1 });
  expect(res.statusCode).toBe(200);
  expect(res.body).toEqual({
    success: true,
    message: 'Request successful',
    data: { a: 1 },
    requestId: 'rid-1',
  });
  ApiResponse.error(res, 404, 'NOT_FOUND', 'Resource not found');
  expect(res.body).toEqual({
    success: false,
    message: 'Resource not found',
    error: { code: 'NOT_FOUND' },
    requestId: 'rid-1',
  });
});

test.each([
  [400, 'badRequest'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'notFound'],
  [409, 'conflict'],
  [422, 'validation'],
  [429, 'tooManyRequests'],
  [500, 'internal'],
  [501, 'notImplemented'],
  [502, 'upstream'],
  [503, 'unavailable'],
  [504, 'timeout'],
])('ApiError %i factory', (status, name) => {
  expect(ApiError[name]().statusCode).toBe(status);
});
test('internal errors are never exposed', () =>
  expect(ApiError.internal('db password is x').expose).toBe(false));

test('pagination bounds', () => {
  expect(parsePagination({})).toEqual({ page: 1, limit: 20, skip: 0 });
  expect(parsePagination({ page: '3', limit: '10' })).toEqual({ page: 3, limit: 10, skip: 20 });
  expect(() => parsePagination({ limit: '1000' })).toThrow();
  expect(() => parsePagination({ page: '0' })).toThrow();
  expect(paginationMeta({ page: 2, limit: 10 }, 25)).toEqual({
    page: 2,
    limit: 10,
    total: 25,
    totalPages: 3,
  });
});

test('crypto helpers', async () => {
  expect(generateToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(generateToken()).not.toBe(generateToken());
  expect(timingSafeEqualStrings('abc', 'abc')).toBe(true);
  expect(timingSafeEqualStrings('abc', 'abd')).toBe(false);
  expect(timingSafeEqualStrings('abc', 'abcd')).toBe(false);
  expect(timingSafeEqualStrings(undefined, 'abc')).toBe(false);
  expect(sha256Hex('a')).toHaveLength(64);
  const h = await hashPassword('correct horse');
  expect(await verifyPassword('correct horse', h)).toBe(true);
  expect(await verifyPassword('wrong', h)).toBe(false);
}, 20000);

test('injection key detection', () => {
  expect(findInjectionKey({ a: 1 })).toBeNull();
  expect(findInjectionKey({ email: { $ne: null } })).toBe('email.$ne');
  expect(findInjectionKey({ 'a.b': 1 })).toBe('a.b');
  expect(findInjectionKey([{ ok: 1 }, { $where: 'x' }])).toBe('[1].$where');
  expect(findInjectionKey(JSON.parse('{"__proto__": {"x":1}}'))).toBe('__proto__');
  expect(sanitizeText(' a\u0000b ')).toBe('ab');
  expect(new RegExp(`^${escapeRegex('a.*b')}$`).test('a.*b')).toBe(true);
  expect(new RegExp(`^${escapeRegex('a.*b')}$`).test('aXXb')).toBe(false);
});

test('object id validation is strict and centralized', () => {
  expect(isValidObjectId(WS)).toBe(true);
  expect(isValidObjectId('123456789012')).toBe(false); // 12-char strings are valid for mongoose, not for us
  expect(isValidObjectId({ $ne: 1 })).toBe(false);
  expect(() => toObjectId('nope')).toThrow(ApiError);
  expect(String(toObjectId(WS))).toBe(WS);
});

test('tenant context is branded and immutable', () => {
  const ctx = createTenantContext({ workspaceId: WS });
  expect(isTenantContext(ctx)).toBe(true);
  expect(isTenantContext({ workspaceId: WS })).toBe(false);
  expect(isTenantContext(JSON.parse(JSON.stringify(ctx)))).toBe(false); // serialization strips the brand
  expect(() => assertTenantContext({ workspaceId: WS })).toThrow();
  expect(() => {
    ctx.workspaceId = 'x';
  }).toThrow();
  expect(() => createTenantContext({ workspaceId: 'bad' })).toThrow();
});
