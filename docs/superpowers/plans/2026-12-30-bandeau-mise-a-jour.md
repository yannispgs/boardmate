# New version banner (Boardmate): implementation plan

**Goal:** a page left open through a release says so, above everything, and offers to reload.

**Architecture:** the commit is baked into the client bundle at build time and compared with `/api/version`. A small
store holds « outdated »; a banner reads it. A CSS variable gives the banner its room, like `--offline-h`.

**Tech Stack:** Next.js 16 App Router, Tailwind v4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-30-bandeau-mise-a-jour-design.md`

## Global constraints

- Code, comments and commits in English; screen text in French, « tu ». `docs/CONVENTIONS.md` applies; no new dependency.
- 100 % coverage on `src/lib/**`.
- Title « Une nouvelle version est en ligne ». Text « Copie ta saisie en cours, puis recharge : continuer ainsi peut
  provoquer des erreurs. » While this phone counts the points: « Note les scores déjà saisis, puis recharge : continuer
  ainsi peut provoquer des erreurs. » Button « Recharger ».
- Red background, white text; not dismissable; never reloads by itself.
- Checks: on return to the foreground, on return of the network, every 5 minutes while visible. Never hidden, offline,
  without a known commit, or once outdated.

## Review focus

- An error, a redirect to the login page or an HTML answer: no banner.
- The count sheet open in its `Modal` (z-50): the banner shows above it, the sheet's header and buttons stay reachable.
- Two checks at once (network and foreground return together): a single request.
- Banner, offline and simulated view together: this order from the top, none covering another, notch included once.
- 320 px wide phone: the text and the button fit in the reserved height.

## Tasks

- [ ] **1. Version.** `next.config.ts` bakes `NEXT_PUBLIC_BUILD_ID` from `VERCEL_GIT_COMMIT_SHA`, overridable for the
  e2e. `src/app/api/version/route.ts`: `GET` → `{ "version": string | null }`, `Cache-Control: no-store`, reachable
  signed out and left out of the proxy (`src/proxy.ts`, `next.config.ts` and `proxy.test.ts` change together).
- [ ] **2. Detection.** `src/lib/ui/app-version.ts`, tested first: `isOutdated(): boolean`,
  `subscribeAppVersion(listener): () => void`, in the manner of `network-status.ts`. The timers and listeners live only
  while something is subscribed. Hook `src/lib/hooks/use-outdated.ts`.
- [ ] **3. Banner.** `src/components/UpdateBanner.tsx`, first in `src/app/layout.tsx`, above z-50; `--update-h` in
  `globals.css`, taken into account by `h-screen-nav`, the sticky banners below it, `Modal`, `Drawer`, `DimVeil` and
  whatever else is fixed to the top. The count is told by the phone's own hold (what feeds `LeaveGuard`). « Recharger »
  is disabled offline.
- [ ] **4. E2E.** `tests/e2e/update-banner.spec.ts`, `/api/version` mocked with `page.route`: shows on the login page
  and signed in; absent when the version matches or the answer is an error; above the open count sheet, with its own
  text; above the offline banner, button disabled; « Recharger » reloads.
