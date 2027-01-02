"use client";

import { type FormEvent, useRef, useState } from "react";
import { reportError } from "@/lib/errors/report-error";
import type { LogoDraft, LogoSource } from "@/lib/game/boardgame-form-draft";
import { createLatestTask } from "@/lib/ui/latest-task";
import { resolveLogo } from "@/lib/ui/logo-image";
import { validateLogoUrl } from "./logo-url";

export type { LogoSource };

/** What a draft keeps of it, and what is under way right now. */
interface LogoState extends LogoDraft {
  checkingUrl: boolean;
  uploading: boolean;
}

/** The picker as it opens on a game whose saved logo is `saved`. */
function openingState(saved: string | null): LogoState {
  return {
    url: saved,
    source: "file",
    urlInput: "",
    // An existing logo is shown as a preview and left untouched unless the user
    // clicks "modifier". We must NOT load it into the URL picker by default:
    // re-validating a Storage URL as a plain link fails (CORS) and blocks saving.
    editing: saved === null,
    fileName: null,
    unsent: false,
    checkingUrl: false,
    uploading: false,
  };
}

/** Whether the user left the picker as it was, whatever got checked since. */
function sameChoice(one: LogoState, other: LogoState): boolean {
  return (
    one.editing === other.editing &&
    one.source === other.source &&
    one.urlInput === other.urlInput &&
    one.fileName === other.fileName
  );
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
  const [logo, setLogo] = useState(() => openingState(saved));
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
    patch({
      fileName: label,
      unsent: false,
      uploading: true,
      checkingUrl: false,
    });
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
      unsent: false,
    });
    setError(null);
    clearFileInput();
  }

  // Cancel a logo change and keep the one already saved.
  function cancelEdit() {
    abandonPending();
    patch({
      editing: false,
      source: "file",
      url: saved,
      urlInput: "",
      fileName: null,
      unsent: false,
    });
    setError(null);
    clearFileInput();
  }

  function switchSource(next: LogoSource) {
    // Pressing the source already open changes nothing — and must not drop the
    // link check that leaving the field has just started.
    if (next === logo.source) {
      return;
    }

    abandonPending();
    patch({ source: next, unsent: false });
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

  // Puts back what a draft kept. An image that had not reached Storage is gone
  // with the reload: its name goes too, and the picker asks for it again.
  function restore(kept: LogoDraft) {
    abandonPending();
    clearFileInput();
    patch({ ...kept, fileName: kept.unsent ? null : kept.fileName });
  }

  // The logo was saved: the picker is back as it would open on it, unless it
  // was touched during the save. `logo` is the one that was submitted, this
  // being the function of the render that submitted it.
  function settle(url: string | null) {
    setLogo(current =>
      sameChoice(current, logo) ? openingState(url) : current,
    );
  }

  // What a draft keeps: neither flag of what is under way, only that an image
  // was still on its way.
  const draft: LogoDraft = {
    url: logo.url,
    source: logo.source,
    urlInput: logo.urlInput,
    editing: logo.editing,
    fileName: logo.fileName,
    unsent: logo.unsent || logo.uploading,
  };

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
    draft,
    restore,
    settle,
  };
}

/** The logo part of the form, as {@link useLogoField} hands it out. */
export type LogoField = ReturnType<typeof useLogoField>;
