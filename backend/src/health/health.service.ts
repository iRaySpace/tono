import { pingDatabase } from './health.repository.js';

export type HealthReport = {
  status: 'ok' | 'degraded';
  uptime_seconds: number;
  checks: {
    database: { status: 'ok' | 'error'; latency_ms: number; message?: string };
  };
};

export async function checkHealth(): Promise<HealthReport> {
  const startedAt = performance.now();

  let database: HealthReport['checks']['database'];

  try {
    await pingDatabase();
    database = { status: 'ok', latency_ms: round(performance.now() - startedAt) };
  } catch (error) {
    database = {
      status: 'error',
      latency_ms: round(performance.now() - startedAt),
      message: error instanceof Error ? error.message : 'unknown error',
    };
  }

  return {
    status: database.status === 'ok' ? 'ok' : 'degraded',
    uptime_seconds: Math.round(process.uptime()),
    checks: { database },
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
