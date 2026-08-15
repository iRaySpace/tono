import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SUPABASE } from '../supabase/supabase.client';
import { ApiError, ApiErrorBody } from './api.types';

/**
 * Everything every call to our API needs, and nothing else: the base URL, the
 * bearer token, and one shape of error.
 *
 * Note what it deliberately does *not* do: redirect on 401. A 401 from `/me` is
 * load-bearing signal — it is how `SessionStore` recognises a confirmed user
 * who has not created a school yet. An interceptor that bounced on it would
 * make `unprovisioned` an unreachable state.
 */
export const apiInterceptor: HttpInterceptorFn = (request, next) => {
  // Absolute URLs are somebody else's host; leave them alone. Supabase's own
  // client uses `fetch` directly and never reaches this interceptor.
  const isOurs = !/^https?:\/\//i.test(request.url);
  if (!isOurs) return next(request);

  const supabase = inject(SUPABASE);

  return from(supabase.auth.getSession()).pipe(
    switchMap(({ data }) => {
      const token = data.session?.access_token;

      return next(
        request.clone({
          url: `${environment.apiUrl}${request.url}`,
          // Never cache the token: `getSession()` silently refreshes an expired
          // one, and a cached string starts failing an hour into a session.
          setHeaders: token ? { Authorization: `Bearer ${token}` } : {},
        }),
      );
    }),
    catchError((error: unknown) => throwError(() => toApiError(error))),
  );
};

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  if (!(error instanceof HttpErrorResponse)) {
    return new ApiError('Something went wrong. Please try again.', 'UNKNOWN', 0);
  }

  // status 0 is the request never landing: offline, DNS, or a CORS rejection —
  // which in development almost always means the API's origin allowlist.
  if (error.status === 0) {
    return new ApiError(
      'We could not reach the server. Check your connection and try again.',
      'NETWORK_ERROR',
      0,
    );
  }

  const body = error.error as Partial<ApiErrorBody> | string | null;

  if (typeof body === 'object' && body?.error?.code) {
    const { code, message, details, requestId } = body.error;
    return new ApiError(message, code, error.status, details, requestId);
  }

  // Anything not carrying the envelope came from in front of the API — a proxy,
  // a load balancer, an HTML error page.
  return new ApiError(
    error.status >= 500
      ? 'The server had a problem. Please try again.'
      : 'Something went wrong. Please try again.',
    'UNKNOWN',
    error.status,
  );
}
