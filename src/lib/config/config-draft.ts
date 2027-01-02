/**
 * What a configuration form keeps as a draft: one field per field of the game's
 * template, so that only the values touched are kept and one the template has
 * dropped since is named.
 *
 * A value is kept as typed: its bounds are checked when saving, not here.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { ConfigValues, FieldSpec } from "@/lib/domain";
import type { DraftFields } from "@/lib/ui/form-draft";
import { z } from "@/lib/zod";

import { fieldSpecSchema } from "./field-spec-schema";

/** The kept value: `name` where the form has one, then `value.<key>`. */
export type ConfigDraft = Record<string, unknown>;

/** The fields of the template editor: the whole list is one. */
export const TEMPLATE_DRAFT_FIELDS: DraftFields<{ fields: FieldSpec[] }> = {
  fields: { label: "Champs", schema: z.array(fieldSpecSchema) },
};

const NAME = "name";

const draftName = (key: string) => `value.${key}`;

/** What a form may hold for a field, or `null` for one it cannot edit. */
function typedSchema(field: FieldSpec): z.ZodType | null {
  switch (field.type) {
    case "integer":
    case "number":
      return z.number().optional();
    case "text":
      return z.string().optional();
    case "boolean":
      return z.boolean().optional();
    case "enum":
      return z.enum(field.options.map(option => option.value)).optional();
    default:
      return null;
  }
}

/** The fields to keep for a template, with the name's when `named`. */
export function configDraftFields(
  template: readonly FieldSpec[],
  named: boolean,
): DraftFields<ConfigDraft> {
  const fields: DraftFields<ConfigDraft> = {};

  if (named) {
    fields[NAME] = { label: "Nom", schema: z.string() };
  }

  for (const field of template) {
    const schema = typedSchema(field);

    if (schema !== null) {
      fields[draftName(field.key)] = { label: field.label, schema };
    }
  }

  return fields;
}

/** The value to keep for the form as it stands. */
export function configDraft(
  template: readonly FieldSpec[],
  values: ConfigValues,
  name?: string,
): ConfigDraft {
  const draft: ConfigDraft = {};

  if (name !== undefined) {
    draft[NAME] = name;
  }

  for (const field of template) {
    if (typedSchema(field) !== null) {
      draft[draftName(field.key)] = values[field.key];
    }
  }

  return draft;
}

/** `current` with the kept values of the editable fields put back over it. */
export function draftedValues(
  template: readonly FieldSpec[],
  draft: ConfigDraft,
  current: ConfigValues,
): ConfigValues {
  const values = { ...current };

  for (const field of template) {
    if (typedSchema(field) !== null) {
      values[field.key] = draft[draftName(field.key)];
    }
  }

  return values;
}

/** The kept name, empty when there is none. */
export function draftedName(draft: ConfigDraft): string {
  const name = draft[NAME];

  return typeof name === "string" ? name : "";
}
