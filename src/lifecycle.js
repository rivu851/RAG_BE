/**
 * Graceful shutdown: stop accepting connections, let in-flight requests finish (bounded), then close dependencies in order.
 * `closers` is an ordered list of { name, close } (HTTP server first is handled here; then queues/workers, Redis, MongoDB).
 */
export function createShutdown({
  server,
  closers = [],
  logger,
  timeoutMs = 15000,
  exit = (code) => process.exit(code),
}) {
  let running = null;
  return function shutdown(signal) {
    if (running) return running;
    running = (async () => {
      logger?.info({ event: 'shutdown_started', signal }, 'Shutting down');
      const timer = setTimeout(() => {
        logger?.error({ event: 'shutdown_timeout' }, 'Forced shutdown after timeout');
        exit(1);
      }, timeoutMs);
      timer.unref?.();
      let failed = false;
      if (server?.listening) {
        await new Promise((resolve) => {
          server.close(() => resolve());
          server.closeIdleConnections?.();
        });
      }
      for (const { name, close } of closers) {
        try {
          await close();
          logger?.info({ event: 'shutdown_closed', name }, `Closed ${name}`);
        } catch (err) {
          failed = true;
          logger?.error(
            { event: 'shutdown_close_failed', name, errorName: err?.name },
            `Failed to close ${name}`,
          );
        }
      }
      clearTimeout(timer);
      logger?.info({ event: 'shutdown_complete', failed }, 'Shutdown complete');
      exit(failed ? 1 : 0);
    })();
    return running;
  };
}
