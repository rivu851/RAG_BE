export const ApiResponse = {
  /** Standard success envelope. SSE endpoints do NOT use this; they stream the AI's own event frames. */
  ok(res, data = {}, message = 'Request successful', statusCode = 200) {
    return res
      .status(statusCode)
      .json({ success: true, message, data, requestId: res.req?.id ?? res.getHeader('X-Request-Id') });
  },
  created(res, data = {}, message = 'Resource created') {
    return ApiResponse.ok(res, data, message, 201);
  },
  error(res, statusCode, code, message = 'Request failed', details) {
    const error = { code };
    if (details !== undefined) error.details = details;
    return res
      .status(statusCode)
      .json({ success: false, message, error, requestId: res.req?.id ?? res.getHeader('X-Request-Id') });
  },
};
