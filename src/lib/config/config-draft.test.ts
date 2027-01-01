import { describe, expect, it } from "vitest";

import type { FieldSpec } from "@/lib/domain";

import {
  configDraft,
  configDraftFields,
  draftedName,
  draftedValues,
  TEMPLATE_DRAFT_FIELDS,
} from "./config-draft";

const TEMPLATE: FieldSpec[] = [
  { key: "points", label: "Points", type: "integer", min: 5 },
  { key: "ratio", label: "Ratio", type: "number" },
  { key: "note", label: "Note", type: "text" },
  { key: "harbour", label: "Port", type: "boolean", targetModifier: 1 },
  {
    key: "mode",
    label: "Mode",
    type: "enum",
    options: [{ value: "a", label: "A" }],
  },
  { key: "extra", label: "Extra", type: "object", fields: [] },
  {
    key: "list",
    label: "Liste",
    type: "array",
    items: { key: "item", label: "Item", type: "text" },
  },
];

const VALUES = {
  points: 10,
  ratio: 0.5,
  note: "vite",
  harbour: true,
  mode: "a",
  extra: { kept: true },
};

describe("configuration draft", () => {
  it("has a field per editable value, and the name's when asked", () => {
    const named = configDraftFields(TEMPLATE, true);

    expect(Object.keys(named)).toEqual([
      "name",
      "value.points",
      "value.ratio",
      "value.note",
      "value.harbour",
      "value.mode",
    ]);
    expect(named["value.points"].label).toBe("Points");
    expect(configDraftFields(TEMPLATE, false)).not.toHaveProperty("name");
  });

  it("keeps the values by field, and the name apart", () => {
    const draft = configDraft(TEMPLATE, VALUES, "Rapide");

    expect(draft).toMatchObject({ name: "Rapide", "value.points": 10 });
    expect(draft).not.toHaveProperty("value.extra");
    expect(draftedName(draft)).toBe("Rapide");
    expect(configDraft(TEMPLATE, VALUES)).not.toHaveProperty("name");
    expect(draftedName(configDraft(TEMPLATE, VALUES))).toBe("");
  });

  it("puts the values back, leaving what no field edits", () => {
    const draft = { ...configDraft(TEMPLATE, VALUES), "value.points": 12 };

    expect(draftedValues(TEMPLATE, draft, VALUES)).toEqual({
      ...VALUES,
      points: 12,
    });
  });

  it("takes a value out of bounds, or emptied, as typed", () => {
    const { schema } = configDraftFields(TEMPLATE, false)["value.points"];

    expect(schema.safeParse(1).success).toBe(true);
    expect(schema.safeParse(undefined).success).toBe(true);
    expect(schema.safeParse("1").success).toBe(false);
  });

  it("refuses a choice the list no longer offers", () => {
    const { schema } = configDraftFields(TEMPLATE, false)["value.mode"];

    expect(schema.safeParse("b").success).toBe(false);
  });
});

describe("template draft", () => {
  const read = (fields: unknown) =>
    TEMPLATE_DRAFT_FIELDS.fields.schema.safeParse(fields);

  it("takes back every kind of field, blank ones and unknown keys too", () => {
    const fields = [
      ...TEMPLATE,
      { key: "", label: "", type: "enum", options: [], somethingNew: 1 },
    ];

    expect(read(fields).data).toEqual(fields);
  });

  it.each([
    ["a field of no known type", [{ key: "a", label: "A", type: "date" }]],
    ["choices that are not a list", [{ key: "a", label: "A", type: "enum" }]],
    ["a field with no key", [{ label: "A", type: "text" }]],
  ])("refuses %s", (_, fields) => {
    expect(read(fields).success).toBe(false);
  });
});
