"use client";

import { type FormEvent, useRef, useState } from "react";
import { reportError } from "@/lib/errors/report-error";
import { createLatestTask } from "@/lib/ui/latest-task";
import { resolveLogo } from "@/lib/ui/logo-image";
import { validateLogoUrl } from "./logo-url";

/** Where a new logo comes from: a picked file, a link, or the clipboard. */
export type LogoSource = "file" | "url" | "paste";

interface LogoState {
  /** The logo previewed, and saved unless a link is still being typed. */
  url: string | null;
  source: LogoSource;
  /** The link as typed, in URL mode. */
  urlInput: string;
  /** Whether the picker is shown, rather than the saved logo untouched. */
  editing: boolean;
  /** What the UI shows as the chosen file (its name, or « Image collée »). */
  fileName: string | null;
  checkingUrl: boolean;
  uploading: boolean;
}

/**
 * The logo part of the boardgame form: the logo picked (file, link or paste),
 * its upload to Storage and the checks on a link. `saved` is the logo of the
 * game being edited; errors go to the form's own message through `setError`.
 */
export function useLogoField(
  saved: string | null,
  uploadLogo: (file: File) => Promise<string>,
  setError: (message: string | null) => void,
) {
  const [logo, setLogo] = useState<LogoState>(() => ({
    url: saved,
    source: "file",
    urlInput: "",
    // An existing logo is shown as a preview and left untouched unless the user
    // clicks "modifier". We must NOT load it into the URL picker by default:
    // re-validating a Storage URL as a plain link fails (CORS) and blocks saving.
    editing: saved === null,
    fileName: null,
    checkingUrl: false,
    uploading: false,
  }));
  const fileRef = useRef<HTMLInputElement>(null);
  // The upload or link check under way: one cancelled or overtaken by a newer
  // choice must not bring its result back afterwards.
  const [pending] = useState(createLatestTask);

  function patch(changes: Partial<LogoState>) {
    setLogo(current => ({ ...current, ...changes }));
  }

  function clearFileInput() {
    if (fileRef.current) {
      fileRef.current.value = "";
    }
  }

  // Drops the upload or link check under way: its result, when it comes, is
  // ignored. The file already sent stays in Storage (nothing deletes logos).
  function abandonPending() {
    pending.cancel();
    patch({ uploading: false, checkingUrl: false });
  }

  // Uploads any logo image (picked file or pasted from the clipboard) to Storage
  // and previews it. `label` is what the UI shows as the chosen source.
  async function uploadFile(file: File, label: string) {
    const isLatest = pending.start();
    patch({ fileName: label, uploading: true, checkingUrl: false });
    setError(null);

    try {
      const url = await uploadLogo(file);

      if (isLatest()) {
        patch({ url });
      }
    } catch (cause) {
      reportError(cause, "logo-upload");
      if (isLatest()) {
        setError("Envoi du logo impossible.");
      }
    } finally {
      if (isLatest()) {
        patch({ uploading: false });
      }
    }
  }

  function pickFile(event: FormEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];

    if (!file) {
      return;
    }

    void uploadFile(file, file.name);
  }

  // Reveal the logo picker (a fresh one) to replace the existing logo.
  function startEdit() {
    abandonPending();
    patch({
      editing: true,
      source: "file",
      url: null,
      urlInput: "",
      fileName: null,
    });
    setError(null);
    clearFileInput();
  }

  // Cancel a logo change and keep the one already saved.
  function cancelEdit() {
    abandonPending();
    patch({ editing: false, source: "file", url: saved });
    setError(null);
  }

  function switchSource(next: LogoSource) {
    // Pressing the source already open changes nothing — and must not drop the
    // link check that leaving the field has just started.
    if (next === logo.source) {
      return;
    }

    abandonPending();
    patch({ source: next });
    setError(null);

    if (next !== "url") {
      // Leaving URL mode (to file or paste): drop any URL preview/input.
      patch({ url: null, urlInput: "", fileName: null });
      clearFileInput();
    }
  }

  // Validates the pasted URL and, if valid, uses it as the logo (live preview).
  async function checkUrl() {
    const url = logo.urlInput.trim();
    const isLatest = pending.start();
    setError(null);

    if (url === "") {
      patch({ url: null, checkingUrl: false });

      return;
    }

    patch({ checkingUrl: true, uploading: false });
    const result = await validateLogoUrl(url);

    if (!isLatest()) {
      return;
    }

    if (result.ok) {
      patch({ url, checkingUrl: false });
    } else {
      patch({ url: null, checkingUrl: false });
      setError(result.reason);
    }
  }

  // The logo to save. An untouched existing logo keeps its value as-is (no
  // re-validation — its Storage URL isn't a plain fetchable link). While
  // editing in URL mode, (re)validate the pasted link before saving.
  function resolve() {
    return resolveLogo(
      logo.url,
      logo.editing && logo.source === "url",
      logo.urlInput,
      validateLogoUrl,
    );
  }

  return {
    ...logo,
    fileRef,
    uploadFile,
    pickFile,
    startEdit,
    cancelEdit,
    switchSource,
    setUrlInput: (urlInput: string) => patch({ urlInput }),
    checkUrl,
    resolve,
  };
}

/** The logo part of the form, as {@link useLogoField} hands it out. */
export type LogoField = ReturnType<typeof useLogoField>;
