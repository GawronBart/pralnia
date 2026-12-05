import type { PostgrestError } from "@supabase/supabase-js";

/** The API returns at most this many rows per request (`max_rows` in supabase/config.toml). */
export const PAGE_SIZE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: PostgrestError | null }>;

/**
 * Every row of a list that can grow past one page (rooms, phones, accounts),
 * read page by page. `page` builds the same query, with a stable order, for the
 * rows `from`..`to` (`.range(from, to)`).
 */
export async function selectAll<T>(
  page: (from: number, to: number) => Page<T>,
  size = PAGE_SIZE,
): Promise<{ data: T[]; error: null } | { data: null; error: PostgrestError }> {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < size) return { data: rows, error: null };
  }
}
