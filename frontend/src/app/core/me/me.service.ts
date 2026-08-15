import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DataEnvelope } from '../http/api.types';
import { unwrapData } from '../http/unwrap';
import { Me } from './me.types';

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
}
