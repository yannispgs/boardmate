# Deploy production on releases only: implementation plan

**Goal:** Vercel builds `main` only when the release PR is merged.

**Architecture:** one `ignoreCommand` in `vercel.json`; release-please is unchanged.

**Tech Stack:** Vercel ignored build step, Vitest, Dependabot.

**Spec:** `docs/superpowers/specs/2026-12-30-deploiement-sur-version-design.md`

## Global constraints

- Exit 0 skips the build, exit 1 runs it. When in doubt, build.
- Marker of a release: `.release-please-manifest.json` differs from the first parent.
- Previews of other branches keep building.

## Review focus

- A release merged as a merge commit, not squashed: builds.
- The branch of the release PR itself: builds a preview, as today.
- A commit without a parent, or no Git history: builds.
- A commit that follows a release: skipped.

## Tasks

- [x] **1. The filter.** `src/lib/release-deploy.test.ts` runs the command of `vercel.json` in a throwaway Git
  repository, on the cases above; see it fail, then create `vercel.json`. Replay it on a depth 10 clone of the real
  history.
- [x] **2. Dependencies.** `.github/dependabot.yml`: `fix` for production, `chore` for development, one group each;
  GitHub Actions stay `chore`.
- [x] **3. Conventions.** `docs/CONVENTIONS.md` §10 and its log: deployment, migrations, who releases.
- [ ] **4. Pull request**, then HouseMate with the same filter, plus the collector's `paths` and `CODEOWNERS`.
- [ ] **5. Going live**, after the owner's agreement: check that production did not move, then release 1.14.0.
