import { PostgrestError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { selectAll } from "@/lib/select-all";

/** A table of `total` rows served `size` rows per request at most, like the API. */
function table(total: number) {
  const calls: [number, number][] = [];
  const page = (from: number, to: number) => {
    calls.push([from, to]);
    const rows = Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => from + i);
    return Promise.resolve({ data: rows, error: null });
  };
  return { page, calls };
}

describe("selectAll", () => {
  it("reads every page of a long list", async () => {
    const { page, calls } = table(2500);
    const { data } = await selectAll(page, 1000);
    expect(data).toHaveLength(2500);
    expect(data?.at(-1)).toBe(2499);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("asks once more after a full last page", async () => {
    const { page, calls } = table(1000);
    expect((await selectAll(page, 1000)).data).toHaveLength(1000);
    expect(calls).toHaveLength(2);
  });

  it("stops at the first error", async () => {
    const error = new PostgrestError({ message: "boom", details: "", hint: "", code: "500" });
    const result = await selectAll(() => Promise.resolve({ data: null, error }), 1000);
    expect(result).toEqual({ data: null, error });
  });
});
