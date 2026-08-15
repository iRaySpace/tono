import { Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { openApiDocument } from './openapi.js';

export const docsRouter = Router();

/*
 * Mounted above the rate limiter (swagger-ui pulls a handful of assets per page
 * load, which would eat a real client's budget), and mounted at all only when
 * NODE_ENV is `development`. The spec documents no secrets, but a public
 * endpoint listing every route is a free reconnaissance gift, and that argument
 * holds on a staging box as much as in production.
 */

/**
 * helmet's default CSP has no `'unsafe-inline'`, and swagger-ui boots from an
 * inline script plus an inline stylesheet — without this the page renders
 * blank. Scoped to /docs, and setting the header again here replaces the one
 * helmet set upstream rather than adding to it.
 */
docsRouter.use(
  '/docs',
  helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  }),
);

/** The spec itself, for client codegen and for anything that isn't a browser. */
docsRouter.get('/docs/openapi.json', (_req, res) => {
  res.json(openApiDocument());
});

docsRouter.use(
  '/docs',
  swaggerUi.serve,
  swaggerUi.setup(undefined, {
    // Served by URL rather than inlined, so the page and the codegen artifact
    // are the same bytes.
    swaggerOptions: { url: '/docs/openapi.json', persistAuthorization: true },
    customSiteTitle: 'Tono API',
  }),
);
