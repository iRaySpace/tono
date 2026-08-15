export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export type PageParams = { page: number; limit: number };

export type PageMeta = {
  page: number;
  limit: number;
  total: number;
};

/** PostgREST takes an inclusive `[from, to]` range rather than offset/limit. */
export function toRange({ page, limit }: PageParams): { from: number; to: number } {
  const from = (page - 1) * limit;
  return { from, to: from + limit - 1 };
}

export function pageMeta(params: PageParams, total: number): PageMeta {
  return { page: params.page, limit: params.limit, total };
}

export type Paginated<T> = { rows: T[]; total: number };
