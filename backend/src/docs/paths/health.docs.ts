import { registry } from '../registry.js';
import { HealthReport } from '../schemas.js';

registry.registerPath({
  method: 'get',
  path: '/health',
  tags: ['Health'],
  summary: 'Liveness and database reachability',
  description:
    'The only public route, and the only one outside `/api/v1`. Liveness and ' +
    'readiness are the same check: an instance that cannot reach Postgres ' +
    'cannot serve anything useful. Sits above the rate limiter, so a probe is ' +
    'never throttled.',
  security: [],
  responses: {
    200: {
      description: 'Process is up and the database answered.',
      content: { 'application/json': { schema: HealthReport } },
    },
    503: {
      description: 'Database unreachable. A load balancer can act on this.',
      content: { 'application/json': { schema: HealthReport } },
    },
  },
});
