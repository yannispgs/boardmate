"use client";

import { fieldClass } from "./form-section";

/** A number box with its caption above it, kept as typed. */
export function NumberBox({
  label,
  min,
  value,
  onChange,
}: Readonly<{
  label: string;
  min: number;
  value: string;
  onChange: (value: string) => void;
}>) {
  return (
    <label className="flex flex-col gap-1 text-xs text-zinc-500">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        value={value}
        onChange={e => onChange(e.target.value)}
        className={fieldClass}
      />
    </label>
  );
}
