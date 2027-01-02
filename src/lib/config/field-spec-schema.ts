/**
 * The shape of a config template's fields, read back from a draft. Keys no
 * schema below names are kept, so a property added to a field later is not lost
 * on the way through. The half-written states of the editor pass: a blank key,
 * a list with no choice yet.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { FieldSpec } from "@/lib/domain";
import { z } from "@/lib/zod";

const text = z.string();
const number = z.number().optional();

const shared = {
  key: text,
  label: text,
  description: text.optional(),
  required: z.boolean().optional(),
};

export const fieldSpecSchema: z.ZodType<FieldSpec> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.looseObject({
      ...shared,
      type: z.literal("integer"),
      min: number,
      max: number,
      default: number,
    }),
    z.looseObject({
      ...shared,
      type: z.literal("number"),
      min: number,
      max: number,
      default: number,
    }),
    z.looseObject({
      ...shared,
      type: z.literal("text"),
      minLength: number,
      maxLength: number,
      default: text.optional(),
    }),
    z.looseObject({
      ...shared,
      type: z.literal("boolean"),
      default: z.boolean().optional(),
      targetModifier: number,
    }),
    z.looseObject({
      ...shared,
      type: z.literal("enum"),
      options: z.array(z.looseObject({ value: text, label: text })),
      default: text.optional(),
    }),
    z.looseObject({
      ...shared,
      type: z.literal("object"),
      fields: z.array(fieldSpecSchema),
    }),
    z.looseObject({
      ...shared,
      type: z.literal("array"),
      items: fieldSpecSchema,
      minItems: number,
      maxItems: number,
    }),
  ]),
);
