export type PaginationParams = { limit: number; cursor?: number };
export type PageResult<T> = { items: T[]; nextCursor?: number };

const MAX_LIMIT = 100;

export function parsePaginationParams(
  searchParams: URLSearchParams,
  defaultLimit: number
): PaginationParams {
  const rawLimit = Number(searchParams.get("limit"));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, MAX_LIMIT)
      : Math.min(defaultLimit, MAX_LIMIT);

  const rawCursor = searchParams.get("cursor");
  const cursor = rawCursor !== null ? Number(rawCursor) : undefined;

  return {
    limit,
    cursor: Number.isFinite(cursor) ? cursor : undefined,
  };
}
