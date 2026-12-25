export class JobNotImplementedError extends Error {
  constructor(queue, name) {
    super(`Job "${name}" is not implemented for queue "${queue}" in Phase 1`);
    this.name = 'JobNotImplementedError';
  }
}

/** Phase 1: only `ping` is handled. Everything else fails loudly (never silently "completed"). */
export async function handleFoundationJob(job, queue) {
  if (job.name === 'ping') return { pong: true, queue, receivedAt: new Date().toISOString() };
  throw new JobNotImplementedError(queue, job.name);
}
