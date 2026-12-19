/**
 * Reify schema.org JSON-LD graphs into plain JSON value trees for TanStack
 * Start's server-fn serializer (which rejects `unknown` / `undefined` fields)
 * without a `JSON.parse(JSON.stringify(...))` serialize-and-reparse round trip.
 */

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

function stripUndefined<T>(value: T): JsonValue | undefined {
  if (value === undefined) return undefined;
  if (value === null || Object(value) !== value) {
    if (
      Object.prototype.toString.call(value) === '[object Number]' &&
      !Number.isFinite(Number(value))
    ) {
      return null;
    }
    // SAFETY: Non-object primitives pass through untouched; non-finite numbers
    // were already normalized to `null` above.
    return value as JsonPrimitive;
  }
  if (Array.isArray(value)) {
    const out: JsonValue[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const cleaned = stripUndefined(value[i]);
      out.push(cleaned === undefined ? null : cleaned);
    }
    return out;
  }
  const out: JsonObject = {};
  // SAFETY: JSON-LD entries are plain object records whose enumerable string
  // keys are copied with `undefined` properties omitted.
  const record = value as Record<string, JsonValue | undefined>;
  for (const key of Object.keys(record)) {
    const entry = record[key];
    if (entry === undefined) continue;
    const cleaned = stripUndefined(entry);
    if (cleaned !== undefined) {
      out[key] = cleaned;
    }
  }
  return out;
}

export function asJsonObjects<T>(value: readonly T[]): JsonObject[] {
  const result: JsonObject[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const cleaned = stripUndefined(value[i]);
    if (cleaned !== undefined && cleaned !== null && !Array.isArray(cleaned)) {
      // SAFETY: Each cleaned element of a JSON-LD object array is a plain JsonObject.
      result.push(cleaned as JsonObject);
    }
  }
  return result;
}
