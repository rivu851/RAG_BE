import { generateRequestId } from '../utils/crypto.js';

const VALID = /^[A-Za-z0-9._-]{8,128}$/;

/** Accepts a well-formed inbound X-Request-Id (so traces span services) or generates one; always echoes it. */
export function requestId() {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    req.id = incoming && VALID.test(incoming) ? incoming : generateRequestId();
    res.setHeader('X-Request-Id', req.id);
    next();
  };
}
