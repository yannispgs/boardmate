"use client";

import { UploadIcon } from "@/components/icons";
import { fieldClass } from "./form-section";
import { LogoPasteZone } from "./LogoPasteZone";
import type { LogoField, LogoSource } from "./use-logo-field";

/** The class of a source tab, the chosen one standing out. */
function tabClass(selected: boolean): string {
  const tone = selected
    ? "bg-indigo-600 text-white"
    : "hover:bg-black/5 dark:hover:bg-white/5";

  return `px-3 py-1 transition ${tone}`;
}

/** What the picker is busy with, or null: an upload, or a link being checked. */
function statusOf(
  logo: Pick<LogoField, "uploading" | "checkingUrl">,
): string | null {
  if (logo.uploading) {
    return "Envoi…";
  }

  return logo.checkingUrl ? "Vérification…" : null;
}

/**
 * Picks a new logo: from a file, a link or the clipboard, with a preview of the
 * one chosen and what is under way (upload, link check).
 */
export function LogoPicker({
  logo,
  onPasteError,
}: Readonly<{
  logo: LogoField;
  onPasteError: (message: string) => void;
}>) {
  const status = statusOf(logo);
  const tab = (source: LogoSource, label: string) => (
    <button
      type="button"
      onClick={() => logo.switchSource(source)}
      aria-pressed={logo.source === source}
      className={tabClass(logo.source === source)}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-zinc-500">Logo</span>
        <div className="flex overflow-hidden rounded-lg border border-black/15 text-xs dark:border-white/15">
          {tab("file", "Fichier")}
          {tab("url", "URL")}
          {tab("paste", "Coller")}
        </div>
      </div>
      <div className="flex items-center gap-3">
        {logo.url ? (
          // biome-ignore lint/performance/noImgElement: arbitrary Storage URLs, no next/image loader configured yet
          <img
            src={logo.url}
            alt="Logo"
            className="h-12 w-12 shrink-0 rounded-lg object-cover"
          />
        ) : null}
        {logo.source === "file" ? (
          <div className="flex min-w-0 items-center gap-2">
            <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-black/15 px-3 py-2 text-sm font-medium transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5">
              <UploadIcon />
              {logo.fileName ? "Changer d'image" : "Choisir une image"}
              <input
                ref={logo.fileRef}
                type="file"
                accept="image/png,image/jpeg"
                onChange={logo.pickFile}
                className="sr-only"
              />
            </label>
            <span className="min-w-0 truncate text-xs text-zinc-500">
              {logo.fileName ?? "PNG ou JPEG"}
            </span>
          </div>
        ) : null}

        {logo.source === "url" ? (
          <input
            type="url"
            inputMode="url"
            value={logo.urlInput}
            onChange={e => logo.setUrlInput(e.target.value)}
            onBlur={logo.checkUrl}
            placeholder="https://exemple.com/logo.png"
            aria-label="URL du logo (PNG ou JPEG)"
            className={`flex-1 ${fieldClass}`}
          />
        ) : null}

        {logo.source === "paste" ? (
          <LogoPasteZone
            fileName={logo.fileName}
            onPasteImage={file => logo.uploadFile(file, "Image collée")}
            onPasteError={onPasteError}
          />
        ) : null}
        {status ? (
          <span className="text-xs text-zinc-500">{status}</span>
        ) : null}
      </div>
      {logo.unsent ? (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          Choisis l&apos;image de nouveau : son envoi n&apos;était pas terminé.
        </p>
      ) : null}
    </div>
  );
}
