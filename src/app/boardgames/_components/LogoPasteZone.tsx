"use client";

import type { ClipboardEvent } from "react";
import { LOGO_MIME, pastedLogoName } from "@/lib/ui/logo-image";
import { fieldClass } from "./form-section";

/**
 * The paste source of the logo picker: a zone to paste an image into, and a
 * button reading the clipboard directly where the browser allows it.
 */
export function LogoPasteZone({
  fileName,
  onPasteImage,
  onPasteError,
}: Readonly<{
  /** What was pasted last, shown in the zone. */
  fileName: string | null;
  onPasteImage: (file: File) => void;
  onPasteError: (message: string) => void;
}>) {
  // Pull an accepted image out of a paste event (Ctrl/Cmd+V into the drop zone).
  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const item = Array.from(event.clipboardData?.items ?? []).find(i =>
      LOGO_MIME.has(i.type),
    );

    if (!item) {
      onPasteError("Le presse-papier ne contient pas d'image PNG ou JPEG.");

      return;
    }

    const file = item.getAsFile();

    if (file) {
      onPasteImage(file);
    }
  }

  // Convenience for the click path: read the clipboard via the async API (needs
  // permission + a secure context). Falls back to the paste zone on failure.
  async function readClipboard() {
    try {
      const items = await navigator.clipboard.read();

      for (const item of items) {
        const type = item.types.find(t => LOGO_MIME.has(t));

        if (type) {
          const blob = await item.getType(type);
          const file = new File([blob], pastedLogoName(type), { type });
          onPasteImage(file);

          return;
        }
      }

      onPasteError("Aucune image dans le presse-papier.");
    } catch {
      onPasteError(
        "Accès au presse-papier refusé. Colle l'image (Ctrl/Cmd + V) dans la zone.",
      );
    }
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <textarea
        readOnly
        onPaste={handlePaste}
        aria-label="Zone de collage du logo"
        placeholder={
          fileName ?? "Clique ici puis colle une image (Ctrl/Cmd + V)"
        }
        rows={2}
        className={`flex-1 resize-none cursor-text text-sm ${fieldClass}`}
      />
      <button
        type="button"
        onClick={readClipboard}
        className="self-start text-xs text-indigo-600 hover:underline dark:text-indigo-400"
      >
        Coller depuis le presse-papier
      </button>
    </div>
  );
}
