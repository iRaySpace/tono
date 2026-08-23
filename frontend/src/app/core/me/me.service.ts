import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DataEnvelope } from '../http/api.types';
import { unwrapData } from '../http/unwrap';
import { Me, UpdateMeInput } from './me.types';

/**
 * `GET /me`. Root-provided but almost nobody should call it directly —
 * `SessionStore` owns the cached copy and the state that comes off it.
 */
@Injectable({ providedIn: 'root' })
export class MeService {

  private readonly http = inject(HttpClient);

  get(): Observable<Me> {
    return this.http.get<DataEnvelope<Me>>('/me').pipe(unwrapData());
  }

  /**
   * `PATCH /me` — the caller's own contact details, and the only write every
   * role may make. The id is never sent: the row updated is the token's own, so
   * "someone else's row" is not a request this route can express.
   *
   * The response is the same `Me` payload `get()` returns — the server builds
   * both with one `toMe` helper. **Do not follow this with `get()`**: what came
   * back already is the new identity, and `SessionStore.applyMe` exists so it
   * can be cached without a second round trip.
   *
   * Send only the changed keys, and an explicit `null` to clear a nullable
   * column. An empty body is a 400 rather than a no-op.
   */
  update(input: UpdateMeInput): Observable<Me> {
    return this.http.patch<DataEnvelope<Me>>('/me', input).pipe(unwrapData());
  }
}
