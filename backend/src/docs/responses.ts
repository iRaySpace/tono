import type { ZodTypeAny } from 'zod';
import { z } from './registry.js';
import { ErrorBody, PageMeta } from './schemas.js';

type ResponseConfig = {
  description: string;
  content: { 'application/json': { schema: ZodTypeAny } };
};

function json(description: string, schema: ZodTypeAny): ResponseConfig {
  return { description, content: { 'application/json': { schema } } };
}

/** `{ "data": {...} }` — the single-resource envelope from §6. */
export function data(description: string, schema: ZodTypeAny): ResponseConfig {
  return json(description, z.object({ data: schema }));
}

/** `{ "data": [...], "meta": {...} }` — the paginated collection envelope. */
export function list(description: string, schema: ZodTypeAny): ResponseConfig {
  return json(description, z.object({ data: z.array(schema), meta: PageMeta }));
}

/** A collection that isn't paginated: nested lists, and `GET /profiles`. */
export function unpagedList(description: string, schema: ZodTypeAny): ResponseConfig {
  return json(description, z.object({ data: z.array(schema) }));
}

export const noContent = { description: 'Deleted. No body.' };

/**
 * The error catalogue, keyed by status so a path spreads in only the ones it
 * can actually return. Descriptions restate the §6 rules that a client has to
 * act on — particularly 401 vs 403 (refresh and retry, or don't bother) and
 * 403 vs 404 (your org but not your role, or not your org at all).
 */
const catalogue = {
  400: json('Validation failed. `error.details` names each offending field.', ErrorBody),
  401: json('Missing, expired, or unprovisioned token. Refresh and retry.', ErrorBody),
  403: json(
    'Valid token, insufficient role — for a resource in your own organization. ' +
      'Anything in another organization is a 404 instead, so the response cannot ' +
      'confirm that it exists.',
    ErrorBody,
  ),
  404: json('Not found, or not in the caller’s organization.', ErrorBody),
  409: json('Conflict: a duplicate link, or a branch that is still in use.', ErrorBody),
  422: json(
    'Semantically rejected — the shape was fine, the meaning was not.',
    ErrorBody,
  ),
} satisfies Record<number, ResponseConfig>;

type ErrorStatus = keyof typeof catalogue;

/** `...errors(400, 404)` on a path's `responses`. */
export function errors(...statuses: ErrorStatus[]): Record<number, ResponseConfig> {
  return Object.fromEntries(statuses.map((status) => [status, catalogue[status]]));
}

/** Every authenticated route can return these two, so no path lists them. */
export const authErrors = errors(401, 403);
