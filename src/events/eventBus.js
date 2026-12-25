import { EventEmitter } from 'node:events';

/** Minimal in-process event bus. Handler errors are isolated so one subscriber cannot break the emitter. */
export function createEventBus({ logger } = {}) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(50);
  return {
    on: (type, handler) =>
      emitter.on(type, async (payload) => {
        try {
          await handler(payload);
        } catch (err) {
          logger?.error(
            { event: 'event_handler_failed', type, errorName: err?.name },
            'Event handler failed',
          );
        }
      }),
    emit: (type, payload) => emitter.emit(type, payload),
  };
}
