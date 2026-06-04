export type PaginationParams = { limit: number; cursor?: number };
export type PageResult<T> = { items: T[]; nextCursor?: number };

const MAX_LIMIT = 100;

function parsePositiveInteger(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function parsePaginationParams(
  searchParams: URLSearchParams,
  defaultLimit: number
): PaginationParams {
  const parsedLimit = parsePositiveInteger(searchParams.get("limit"));
  const safeDefaultLimit =
    Number.isInteger(defaultLimit) && defaultLimit > 0 ? defaultLimit : MAX_LIMIT;
  const limit = Math.min(parsedLimit ?? safeDefaultLimit, MAX_LIMIT);

  return {
    limit,
    cursor: parsePositiveInteger(searchParams.get("cursor")),
  };
}
