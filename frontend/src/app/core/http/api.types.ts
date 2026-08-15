/**
 * The Tono API's wire contract. The backend guarantees one envelope on success
 * and one on failure, which is the whole reason this file is three types and
 * not a per-endpoint zoo.
 */

/** Single resource: `{ "data": { … } }`. */
export interface DataEnvelope<T> {
  data: T;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
}

/** Collection: `{ "data": [ … ], "meta": { … } }`. */
export interface ListEnvelope<T> {
  data: T[];
  meta: PageMeta;
}

/** The failure envelope, before `apiInterceptor` turns it into an `ApiError`. */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

/**
 * A failed API call. `message` is safe to render — the backend never echoes a
 * driver string or a stack trace past its error handler — and `code` is what
 * callers branch on.
 *
 * `status` 0 means the request never reached the server (offline, CORS, DNS);
 * `code` is `NETWORK_ERROR` there, which no backend response can produce.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Worth retrying: nothing the caller can fix by changing the request. */
  get isTransient(): boolean {
    return this.status === 0 || this.status >= 500;
  }
}

/**
 * One flattened Zod issue, as `error.details` carries them on a 400. `path` is
 * dotted and prefixed with the request part it came from — `body.name`, not
 * `name` — because three parts of a request can each fail.
 */
export interface ApiIssue {
  path: string;
  message: string;
  code: string;
}

/** Narrows the `unknown` `details` of a `VALIDATION_ERROR` to the issue list. */
export function toIssues(details: unknown): ApiIssue[] {
  if (!Array.isArray(details)) return [];

  return details.filter(
    (issue): issue is ApiIssue =>
      typeof issue === 'object' &&
      issue !== null &&
      typeof (issue as ApiIssue).path === 'string' &&
      typeof (issue as ApiIssue).message === 'string',
  );
}
