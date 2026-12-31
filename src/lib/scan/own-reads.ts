/** `load` asked once per id for a run: a read several scans keep, or a
 *  home that is also a scan's own read, is asked for once. */
export function onceById<T>(load: (ids: readonly string[]) => Promise<ReadonlyMap<string, T>>) {
  const held = new Map<string, T | null>();
  return async (ids: readonly string[]): Promise<Map<string, T>> => {
    const missing = [...new Set(ids.filter((id) => !held.has(id)))];
    if (missing.length > 0) {
      const got = await load(missing);
      for (const id of missing) held.set(id, got.get(id) ?? null);
    }
    const out = new Map<string, T>();
    for (const id of ids) {
      const value = held.get(id);
      if (value !== undefined && value !== null) out.set(id, value);
    }
    return out;
  };
}
