"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, use, useState } from "react";

import { tabBarClass, tabPillClass } from "@/components/TabButton";
import { TabSkeleton } from "./TabSkeleton";

/** The facets of one game, in the order you meet them, with their skeleton. */
const TABS = [
  { segment: "edit", label: "Configuration", blocks: 3, wide: false },
  { segment: "extensions", label: "Extensions", blocks: 2, wide: true },
  { segment: "records", label: "Records", blocks: 2, wide: false },
] as const;

type Press = { segment: string; from: string } | undefined;

const PressContext = createContext<{
  pressed: Press;
  press: (pressed: Press) => void;
}>({ pressed: undefined, press: () => {} });

/**
 * Which tab is open: the one just pressed while the path is still the one it
 * was pressed from, the path's own otherwise — so the back button and any other
 * way of moving hand everything straight back to the URL.
 */
function useOpenTab(): { open: string | undefined; pending: boolean } {
  const pathname = usePathname();
  const { pressed } = use(PressContext);
  const here = pathname.split("/").at(-1);
  const pending = pressed?.from === pathname && pressed.segment !== here;

  return { open: pending ? pressed?.segment : here, pending };
}

/** Holds the last press, shared by the tab bar and the tab under it. */
export function BoardgameTabsProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const [pressed, press] = useState<Press>();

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
          onClick={() => press({ segment: tab.segment, from: pathname })}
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
  const waiting = pending ? TABS.find(tab => tab.segment === open) : undefined;

  return waiting ? (
    <TabSkeleton blocks={waiting.blocks} wide={waiting.wide} />
  ) : (
    children
  );
}
