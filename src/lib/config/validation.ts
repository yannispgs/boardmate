import type { ConfigValues, FieldSpec } from "@/lib/domain";
import { z } from "@/lib/zod";

/**
 * Compiles a config template (`FieldSpec[]`) into a Zod schema at runtime, so a
 * config created in-app can never hold invalid values. Fully recursive: object
 * and array fields rebuild schemas from their nested specs.
 */
export function buildConfigSchema(fields: FieldSpec[]): z.ZodObject {
  const shape: Record<string, z.ZodType> = {};
  for (const field of fields) {
    shape[field.key] = fieldToZod(field);
  }
  return z.object(shape);
}

function fieldToZod(field: FieldSpec): z.ZodType {
  const base = baseFieldToZod(field);
  return field.required === false ? base.optional() : base;
}

/**
 * Applies optional lower/upper bounds. `.min`/`.max` mean value range for
 * numbers, length for strings and item count for arrays — the same two calls
 * across all three, so every bounded field type reuses this instead of
 * repeating the null checks.
 */
function bounded<S extends z.ZodNumber | z.ZodString | z.ZodArray>(
  s: S,
  lo: number | null | undefined,
  hi: number | null | undefined,
): S {
  let r = s;
  if (lo != null) {
    r = r.min(lo) as S;
  }
  if (hi != null) {
    r = r.max(hi) as S;
  }
  return r;
}

function baseFieldToZod(field: FieldSpec): z.ZodType {
  switch (field.type) {
    case "integer":
      return bounded(z.number().int(), field.min, field.max);
    case "number":
      return bounded(z.number(), field.min, field.max);
    case "text":
      return bounded(z.string(), field.minLength, field.maxLength);
    case "boolean":
      return z.boolean();
    case "enum":
      return z.enum(field.options.map(o => o.value) as [string, ...string[]]);
    case "object":
      return buildConfigSchema(field.fields);
    case "array":
      return bounded(
        z.array(fieldToZod(field.items)),
        field.minItems,
        field.maxItems,
      );
  }
}

export function validateConfigValues(
  fields: FieldSpec[],
  values: unknown,
): z.ZodSafeParseResult<ConfigValues> {
  return buildConfigSchema(fields).safeParse(
    values,
  ) as z.ZodSafeParseResult<ConfigValues>;
}

/** What a bound counts: nothing to name for a number, whose value it is. */
const BOUND_UNITS: Partial<Record<string, string>> = {
  string: " caractère(s)",
  array: " élément(s)",
};

function boundText(bound: number | bigint, origin: string): string {
  return `${bound}${BOUND_UNITS[origin] ?? ""}`;
}

/**
 * What an issue says beside its field. Zod's own message is English and names
 * types (« expected number, received undefined »), so it is never shown: only
 * the bound that was missed is, when there is one.
 */
function issueText(issue: z.core.$ZodIssue): string {
  if (issue.code === "too_small") {
    return `Minimum : ${boundText(issue.minimum, issue.origin)}.`;
  }

  if (issue.code === "too_big") {
    return `Maximum : ${boundText(issue.maximum, issue.origin)}.`;
  }

  return "Valeur invalide.";
}

/**
 * Reduces a Zod error to at most one message per top-level field key, so each
 * message can be surfaced inline next to the `ConfigField` it belongs to.
 */
export function collectFieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    if (key && !errors[key]) {
      errors[key] = issueText(issue);
    }
  }
  return errors;
}

/** Initial values for a form built from a template (uses declared defaults). */
export function buildDefaults(fields: FieldSpec[]): ConfigValues {
  const out: ConfigValues = {};
  for (const field of fields) {
    const value = defaultFor(field);
    if (value !== undefined) {
      out[field.key] = value;
    }
  }
  return out;
}

function defaultFor(field: FieldSpec): unknown {
  switch (field.type) {
    case "integer":
    case "number":
    case "text":
      return field.default;
    case "boolean":
      return field.default ?? false;
    case "enum":
      return field.default ?? field.options[0]?.value;
    case "object":
      return buildDefaults(field.fields);
    case "array":
      return [];
  }
}
