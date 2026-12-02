"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, use, useEffect, useState } from "react";

import { tabBarClass, tabPillClass } from "@/components/TabButton";
import { TAB_SKELETONS, type TabSegment, TabSkeleton } from "./TabSkeleton";

/** The facets of one game, in the order you meet them. */
const TABS = [
  { segment: "edit", label: "Configuration" },
  { segment: "extensions", label: "Extensions" },
  { segment: "records", label: "Records" },
] as const;

/**
 * How long a press may hold the skeleton up on its own. Past that the router
 * has given up or fallen back to a full load, and the tab that is really open
 * is shown again rather than a skeleton with no end.
 */
const PRESS_TIMEOUT_MS = 10_000;

type Press = { segment: string; from: string } | undefined;

const PressContext = createContext<{
  pressed: Press;
  press: (pressed: Press) => void;
}>({ pressed: undefined, press: () => {} });

/**
 * Which tab is open: the one just pressed while the path has not moved since,
 * the path's own otherwise.
 */
function useOpenTab(): { open: string | undefined; pending: boolean } {
  const pathname = usePathname();
  const { pressed } = use(PressContext);
  const here = pathname.split("/").at(-1);
  const pending = pressed?.from === pathname && pressed.segment !== here;

  return { open: pending ? pressed?.segment : here, pending };
}

/**
 * Holds the last press, shared by the tab bar and the tab under it. Any move of
 * the path forgets it — the press landing, but also the back button walking to
 * the very page it was made from — so the URL takes over again.
 */
export function BoardgameTabsProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const pathname = usePathname();
  const [pressed, press] = useState<Press>();
  const [seen, setSeen] = useState(pathname);

  if (seen !== pathname) {
    setSeen(pathname);
    press(undefined);
  }

  useEffect(() => {
    if (pressed === undefined) {
      return;
    }

    const timer = setTimeout(() => press(undefined), PRESS_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [pressed]);

  return <PressContext value={{ pressed, press }}>{children}</PressContext>;
}

/**
 * The tab bar of a game's own page. Each tab is a real URL rather than a piece
 * of state: a game is a place, so its facets are shareable, the back button
 * walks between them, and a link from elsewhere can open the one it means.
 *
 * The pill follows the press, not the router. The router usually commits the
 * navigation at the press anyway, thanks to each tab's `loading.tsx`
 * ({@link TabSkeleton}) — but only once that fallback has been prefetched, and
 * on a slow phone it may not have been: the pill would then wait for the
 * server, which reads as a click that missed.
 */
export function BoardgameTabs({
  boardgameId,
}: Readonly<{ boardgameId: string }>) {
  const pathname = usePathname();
  const { press } = use(PressContext);
  const { open } = useOpenTab();

  return (
    <nav className={tabBarClass}>
      {TABS.map(tab => (
        <Link
          key={tab.segment}
          href={`/boardgames/${boardgameId}/${tab.segment}`}
          // Not onClick: a Ctrl-click opens a browser tab and navigates nowhere
          // here, so only a navigation the router really starts counts.
          onNavigate={() => press({ segment: tab.segment, from: pathname })}
          // Which one is open, said in the markup and not only in a colour —
          // it is what the suite reads to prove the pill moves on the press.
          aria-current={tab.segment === open ? "page" : undefined}
          className={`text-center ${tabPillClass(tab.segment === open)}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * The open tab — or, between a press and the router catching up, the pressed
 * tab's skeleton, so the wait shows under the pill that has already moved.
 */
export function BoardgameTabBody({
  children,
}: Readonly<{ children: ReactNode }>) {
  const { open, pending } = useOpenTab();
  const waiting = pending ? TAB_SKELETONS[open as TabSegment] : undefined;

  return waiting ? <TabSkeleton {...waiting} /> : children;
}
