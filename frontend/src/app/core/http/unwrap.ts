import { OperatorFunction, map } from 'rxjs';
import { DataEnvelope, ListEnvelope, PageMeta } from './api.types';

/**
 * `{ data: T }` → `T`. The envelope exists so the frontend writes one unwrap;
 * this is it. Services call it, not the interceptor — an interceptor that
 * rewrote success bodies would make `HttpClient.get<T>()` lie about its type.
 */
export function unwrapData<T>(): OperatorFunction<DataEnvelope<T>, T> {
  return map((envelope) => envelope.data);
}

/** Same for collections, keeping `meta` alongside the rows. */
export function unwrapList<T>(): OperatorFunction<
  ListEnvelope<T>,
  { items: T[]; meta: PageMeta }
> {
  return map((envelope) => ({ items: envelope.data, meta: envelope.meta }));
}
