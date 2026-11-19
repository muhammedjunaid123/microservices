import amqp from "amqplib";

class EventBus {
  constructor({
    url = process.env.RABBITMQ_URL,
    exchange = process.env.RABBITMQ_EXCHANGE || "application.events",
    logger = console,
  } = {}) {
    if (!url) {
      throw new Error("RABBITMQ_URL is required");
    }

    this.url = url;
    this.exchange = exchange;
    this.dlqExchange = `${exchange}.dlq`;
    this.logger = logger;

    this.connection = null;
    this.channel = null;
    this.connecting = null;
    this.consumers = new Map();
    this.reconnectTimer = null;
    this.closed = false;
  }

  async connect() {
    if (this.channel) return;

    if (this.connecting) {
      return this.connecting;
    }

    this.closed = false;

    this.connecting = this.#createConnection();

    try {
      await this.connecting;
    } finally {
      this.connecting = null;
    }
  }

  async #createConnection() {
    this.logger.info("Connecting to RabbitMQ...");

    const connection = await amqp.connect(this.url);

    this.connection = connection;

    connection.on("error", (error) => {
      this.logger.error("RabbitMQ connection error:", error);
    });

    connection.on("close", () => {
      this.logger.warn("RabbitMQ connection closed");

      this.connection = null;
      this.channel = null;

      if (!this.closed) {
        this.#scheduleReconnect();
      }
    });

    const channel = await connection.createConfirmChannel();

    this.channel = channel;

    await channel.assertExchange(this.exchange, "topic", {
      durable: true,
    });

    await channel.assertExchange(this.dlqExchange, "topic", {
      durable: true,
    });

    this.logger.info("RabbitMQ connected successfully");

    // Restore consumers after reconnection.
    for (const consumer of this.consumers.values()) {
      await this.#setupConsumer(consumer);
    }
  }

  #scheduleReconnect() {
    if (this.reconnectTimer || this.closed) return;

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;

      try {
        await this.connect();
      } catch (error) {
        this.logger.error("RabbitMQ reconnection failed:", error);
        this.#scheduleReconnect();
      }
    }, 5000);
  }

  async publish(routingKey, payload) {
    await this.connect();

    const message = {
      eventId: crypto.randomUUID(),
      event: routingKey,
      payload,
      occurredAt: new Date().toISOString(),
    };

    const buffer = Buffer.from(JSON.stringify(message));

    await new Promise((resolve, reject) => {
      this.channel.publish(
        this.exchange,
        routingKey,
        buffer,
        {
          persistent: true,
          contentType: "application/json",
          messageId: message.eventId,
          timestamp: Date.now(),
        },
        (error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        },
      );
    });

    this.logger.info(`Published event: ${routingKey}`);

    return message.eventId;
  }

  async subscribe(routingKey, handler, { queue }) {
    if (!queue) {
      throw new Error("A queue name is required");
    }

    const consumer = {
      routingKey,
      handler,
      queue,
    };

    this.consumers.set(queue, consumer);

    await this.connect();

    // The consumer may already have been restored by connect().
    await this.#setupConsumer(consumer);
  }

  async #setupConsumer({ routingKey, handler, queue }) {
    if (!this.channel) return;

    const channel = this.channel;

    // Create the dead-letter queue.
    const dlq = `${queue}.dlq`;

    await channel.assertQueue(dlq, {
      durable: true,
    });

    await channel.bindQueue(dlq, this.dlqExchange, "#");

    // Create the main queue.
    await channel.assertQueue(queue, {
      durable: true,
      arguments: {
        "x-dead-letter-exchange": this.dlqExchange,
      },
    });

    await channel.bindQueue(queue, this.exchange, routingKey);

    await channel.consume(queue, async (message) => {
      if (!message) return;

      try {
        const event = JSON.parse(message.content.toString());

        await handler(event.payload, event);

        channel.ack(message);

        this.logger.info(`Processed event: ${event.event}`);
      } catch (error) {
        this.logger.error(`Failed processing event from ${queue}:`, error);

        // Send failed messages to the DLQ.
        channel.nack(message, false, false);
      }
    });

    this.logger.info(`Subscribed: ${routingKey} -> ${queue}`);
  }

  async close() {
    this.closed = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const connection = this.connection;

    this.channel = null;
    this.connection = null;

    if (connection) {
      await connection.close();
    }
  }
}

const eventBus = new EventBus();

export default eventBus;
