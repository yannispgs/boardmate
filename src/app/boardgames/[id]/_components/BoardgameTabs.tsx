"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, use, useMemo, useState } from "react";

import { tabBarClass, tabPillClass } from "@/components/TabButton";
import { TAB_SKELETONS, type TabSegment, TabSkeleton } from "./TabSkeleton";

/** The facets of one game, in the order you meet them. */
const TABS = [
  { segment: "edit", label: "Configuration" },
  { segment: "extensions", label: "Extensions" },
  { segment: "records", label: "Records" },
] as const satisfies readonly { segment: TabSegment; label: string }[];

type Press = { segment: TabSegment; from: string } | undefined;

const PressContext = createContext<{
  pressed: Press;
  press: (pressed: Press) => void;
}>({ pressed: undefined, press: () => {} });

/**
 * Which tab is open: the one just pressed while the path has not moved since,
 * the path's own otherwise.
 */
function useOpenTab(): { open: string | undefined; pending: Press } {
  const pathname = usePathname();
  const { pressed } = use(PressContext);
  const here = pathname.split("/").at(-1);
  const pending =
    pressed?.from === pathname && pressed.segment !== here
      ? pressed
      : undefined;

  return { open: pending ? pending.segment : here, pending };
}

/**
 * Holds the last press, shared by the tab bar and the tab under it. Any move of
 * the path forgets it — the press landing, but also the back button walking to
 * the very page it was made from — so the URL takes over again.
 *
 * No give-up timer: a navigation the router cannot finish ends in a full page
 * load, which drops the press with everything else, and one still on its way
 * should keep its pill — handing the old tab back mid-wait reads as a press
 * that missed, then the page jumps a second time when the answer lands.
 */
export function BoardgameTabsProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const pathname = usePathname();
  const [pressed, setPressed] = useState<Press>();
  const [seen, setSeen] = useState(pathname);

  if (seen !== pathname) {
    setSeen(pathname);
    setPressed(undefined);
  }

  const value = useMemo(() => ({ pressed, press: setPressed }), [pressed]);

  return <PressContext value={value}>{children}</PressContext>;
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
  const { pending } = useOpenTab();

  return pending ? (
    <TabSkeleton {...TAB_SKELETONS[pending.segment]} />
  ) : (
    children
  );
}
