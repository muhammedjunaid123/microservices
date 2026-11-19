// In-process event bus. Modules use it to react to each other WITHOUT importing each other.
//
// Handlers run inside the publisher's database transaction (`tx`), so the change and
// every reaction to it commit or roll back together: no lost or half-applied events.
// (In the microservices version this becomes RabbitMQ + a transactional outbox.)
export function createEventBus(logger) {
  const handlers = new Map(); // event -> [handler]

  return {
    subscribe(event, handler) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },

    async publish(event, payload, { tx }) {
      logger.info({ event, payload }, 'domain event');
      for (const handler of handlers.get(event) ?? []) {
        await handler(payload, { tx });
      }
    },
  };
}
