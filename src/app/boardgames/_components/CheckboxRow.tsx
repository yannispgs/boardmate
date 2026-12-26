"use client";

import type { ReactNode } from "react";

/** A checkbox with its caption — and, often, an info tip — on one line. */
export function CheckboxRow({
  checked,
  onChange,
  children,
}: Readonly<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}>) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
      />
      {children}
    </label>
  );
}
