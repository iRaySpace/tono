import type { Response } from 'express';
import type { PageMeta } from './pagination.js';

/**
 * One envelope shape, everywhere. The frontend writes one unwrap helper.
 */
export type DataEnvelope<T> = { data: T };
export type ListEnvelope<T> = { data: T[]; meta: PageMeta };

export function ok<T>(res: Response, data: T): Response {
  return res.status(200).json({ data } satisfies DataEnvelope<T>);
}

export function okList<T>(res: Response, data: T[], meta: PageMeta): Response {
  return res.status(200).json({ data, meta } satisfies ListEnvelope<T>);
}

/** 201 with a `Location` header, per §6. */
export function created<T>(res: Response, data: T, location?: string): Response {
  if (location) res.location(location);
  return res.status(201).json({ data } satisfies DataEnvelope<T>);
}

export function noContent(res: Response): Response {
  return res.status(204).end();
}
