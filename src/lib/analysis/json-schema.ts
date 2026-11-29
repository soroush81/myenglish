/**
 * Reduce a JSON Schema to the subset Gemini's responseJsonSchema documents as supported
 * (per the @google/genai SDK docs): $id, $defs, $ref, $anchor, type, format, title, description, enum,
 * items, prefixItems, minItems, maxItems, minimum, maximum, anyOf, oneOf, properties,
 * additionalProperties, required. Anything else (e.g. $schema, minLength, pattern) is dropped.
 */
const ALLOWED = new Set([
  "$id", "$defs", "$ref", "$anchor", "type", "format", "title", "description", "enum", "items", "prefixItems",
  "minItems", "maxItems", "minimum", "maximum", "anyOf", "oneOf", "properties", "additionalProperties", "required",
]);

export function toGeminiJsonSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiJsonSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (!ALLOWED.has(k)) continue;
    if (k === "properties" || k === "$defs") {
      out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, toGeminiJsonSchema(pv)]));
    } else if (k === "items" || k === "anyOf" || k === "oneOf" || k === "prefixItems" || (k === "additionalProperties" && typeof v === "object")) {
      out[k] = toGeminiJsonSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}
