export interface PaginationInfo {
  page: number;
  totalPages: number;
  total: number;
  start: number;
  end: number;
  hasPrev: boolean;
  hasNext: boolean;
  showControls: boolean;
}

/** Compute clamped pagination bounds and display range for list views. */
export function getPaginationInfo(
  page: number,
  limit: number,
  total: number,
  totalPages: number,
): PaginationInfo {
  const safeTotal = Math.max(0, total);
  const safeLimit = Math.max(1, limit);
  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, page), safeTotalPages);

  if (safeTotal === 0) {
    return {
      page: 1,
      totalPages: 1,
      total: 0,
      start: 0,
      end: 0,
      hasPrev: false,
      hasNext: false,
      showControls: false,
    };
  }

  const start = (safePage - 1) * safeLimit + 1;
  const end = Math.min(safeTotal, safePage * safeLimit);

  return {
    page: safePage,
    totalPages: safeTotalPages,
    total: safeTotal,
    start,
    end,
    hasPrev: safePage > 1,
    hasNext: safePage < safeTotalPages,
    showControls: safeTotalPages > 1,
  };
}
