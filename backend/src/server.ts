import { createApp } from './app.js';
import { closePool } from './db/pool.js';
import { env } from './config/env.js';
import { logger } from './common/logger.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'tono backend listening');
});

/** Finish in-flight requests before exiting, so a deploy doesn't drop them. */
function shutdown(signal: string): void {
  logger.info({ signal }, 'shutting down');

  server.close(async (error) => {
    if (error) {
      logger.error({ err: error }, 'error during shutdown');
      process.exit(1);
    }

    // Only after the last request finished: closing the pool first would fail
    // whatever transaction is still open.
    await closePool().catch((poolError: unknown) => {
      logger.error({ err: poolError }, 'error closing the postgres pool');
    });

    process.exit(0);
  });

  // Don't hang forever on a stuck connection.
  setTimeout(() => {
    logger.warn('forcing shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled promise rejection');
  process.exit(1);
});
