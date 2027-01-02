"use client";

import { useCallback, useState } from "react";

/** Puts one field of a form's value, from its new value or from the old one. */
export type FieldSetter<V> = <K extends keyof V>(
  name: K,
  next: V[K] | ((current: V[K]) => V[K]),
) => void;

/**
 * A form's whole value in one state — what a draft keeps and hands back — with
 * a setter per field. No field may itself be a function.
 */
export function useFields<V extends object>(initial: () => V) {
  const [value, setValue] = useState(initial);

  const setField: FieldSetter<V> = useCallback((name, next) => {
    setValue(current => ({
      ...current,
      [name]:
        typeof next === "function"
          ? (next as (field: unknown) => unknown)(current[name])
          : next,
    }));
  }, []);

  return [value, setField, setValue] as const;
}
