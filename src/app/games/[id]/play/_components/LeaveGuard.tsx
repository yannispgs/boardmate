"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { holdCounting, isLeaveAgreed } from "@/lib/ui/counting-registry";

/**
 * Asks before leaving the page while this phone is counting the points: a
 * stray tap on the tab bar would otherwise throw away a sheet half filled in,
 * and give the form back to the table as it went.
 *
 * Links inside the app get the app's own dialog, and so does the back button
 * (the browser's, Android's, the iPhone's swipe): a page may not hold it back,
 * so the guard lays a spare entry of this same page on top of the history for
 * it to spend, and asks. Once the form is given back, a press spends the spare
 * entry and carries on, as if it had never been there. Reloading or closing the tab gets the browser's own
 * dialog, which is the only one a page may show at that moment.
 */
export function LeaveGuard({
  active,
  onLeave,
}: Readonly<{
  active: boolean;
  /** Gives the form back before the page goes. */
  onLeave: () => Promise<void>;
}>) {
  const router = useRouter();
  const [target, setTarget] = useState<Exit | null>(null);

  useEffect(() => {
    // No address: the same page, one step deeper, for the back button to spend.
    // Laid once and left there: the hold may flicker as the phones agree on
    // it, and the history must not follow every flicker.
    if (active) {
      laySpare();
    }
  }, [active]);

  // Told to the rest of the app, for the « new version » banner to say what
  // reloading would cost here.
  useEffect(() => {
    if (!active) {
      return;
    }

    return holdCounting();
  }, [active]);

  useEffect(() => {
    if (!active) {
      return;
    }

    askBack = () => setTarget(BACK);

    return () => {
      askBack = null;
    };
  }, [active]);

  useEffect(() => {
    if (!active) {
      return;
    }

    // Capture, on the document: it runs before the app's own link handling,
    // which would otherwise navigate before anything could ask.
    const onClick = (event: MouseEvent) => {
      const href = leavingHref(event);

      if (href === null) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      setTarget({ href });
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isLeaveAgreed()) {
        event.preventDefault();
      }
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);

    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [active]);

  if (!active || target === null) {
    return null;
  }

  return (
    <ConfirmDialog
      message="Tu es en train de compter les points. Quitter la page ?"
      details={
        <>
          <p className="text-sm font-bold text-red-600 dark:text-red-400">
            Les scores saisis seront perdus et devront être saisis à nouveau.
          </p>
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
            Un autre joueur pourra alors reprendre le comptage.
          </p>
        </>
      }
      confirmLabel="Quitter"
      onConfirm={() => {
        // The player has chosen to go: whatever the history does next is theirs.
        sparePath = null;
        askBack = null;
        setTarget(null);
        void onLeave().finally(() => {
          if (target === BACK && window.history.length > 2) {
            // Back past the spare entry and this page's own.
            window.history.go(-2);
          } else if (target === BACK) {
            // Nothing behind this page in the tab, opened from a shared link:
            // the parties it belongs to.
            router.replace("/games");
          } else {
            // The link takes the spare entry's place, so back from there
            // lands on this page, once.
            router.replace(target.href);
          }
        });
      }}
      onCancel={() => setTarget(null)}
    />
  );
}

/** The spare history entry, told apart from the app's own. */
const SPARE = { boardmateLeaveGuard: true };

// The spare entry outlives the guard: the screen gives way to the recap with
// it still on top of the history. So it is kept track of here, for the whole
// page, by the address it was laid on.
let sparePath: string | null = null;
/** Set while a guard is up: asks the player before going back. */
let askBack: (() => void) | null = null;
let listening = false;

function here(): string {
  return window.location.pathname + window.location.search;
}

function onSpare(): boolean {
  return window.history.state?.boardmateLeaveGuard === true;
}

/** Laid once per page: a guard shown again finds it already there. */
function laySpare() {
  if (!listening) {
    window.addEventListener("popstate", onPopState);
    listening = true;
  }
  if (!onSpare()) {
    window.history.pushState(SPARE, "");
  }

  sparePath = here();
}

function onPopState() {
  // Only a step off the spare entry, onto its page's own, is ours to handle.
  if (sparePath === null || here() !== sparePath || onSpare()) {
    return;
  }

  if (askBack === null) {
    // The form given back meanwhile: the press goes on where it was going.
    sparePath = null;
    window.history.back();
  } else {
    // Spent: laid again, and the player asked.
    window.history.pushState(SPARE, "");
    askBack();
  }
}

const BACK = "back";

/** Where the player was going: back, or down a link. */
type Exit = typeof BACK | { href: string };

/**
 * Where a click would take the page, when it leaves it: a plain click on a
 * link to another address. A modified click opens a new tab and leaves this one
 * — and its form — where they are.
 */
function leavingHref(event: MouseEvent): string | null {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return null;
  }

  const link = (event.target as Element | null)?.closest?.("a[href]");

  if (!(link instanceof HTMLAnchorElement) || link.target === "_blank") {
    return null;
  }

  const url = new URL(link.href, window.location.href);

  if (url.origin !== window.location.origin) {
    return null;
  }

  const here = window.location.pathname + window.location.search;
  const there = url.pathname + url.search;

  return there === here ? null : there + url.hash;
}
