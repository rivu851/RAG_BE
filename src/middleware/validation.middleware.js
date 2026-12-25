import { ApiError } from '../utils/ApiError.js';
import { assertNoInjection } from '../utils/sanitize.js';

/**
 * validate({ body, query, params }) — Zod schemas. Unknown keys are rejected when the schema is `.strict()`.
 * Parsed values are stored on req.validated (Express 5 makes req.query read-only).
 */
export function validate(schemas) {
  return (req, _res, next) => {
    try {
      req.validated = {};
      for (const part of ['params', 'query', 'body']) {
        if (!schemas[part]) continue;
        const result = schemas[part].safeParse(req[part] ?? {});
        if (!result.success) {
          return next(
            ApiError.validation(
              'Validation failed',
              result.error.issues.map((i) => ({ path: [part, ...i.path].join('.'), message: i.message })),
            ),
          );
        }
        req.validated[part] = result.data;
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/** Rejects MongoDB operator/path injection ($-prefixed or dotted keys, __proto__) anywhere in body, query and params. */
export function rejectMongoInjection() {
  return (req, _res, next) => {
    try {
      assertNoInjection(req.body, 'body');
      assertNoInjection(req.query, 'query');
      assertNoInjection(req.params, 'params');
      next();
    } catch (err) {
      next(err);
    }
  };
}
