# AGENTS.md

Julien Petit-Colboc's portfolio: a one-screen Game of Life board, a CV page, static build in French and English.

## Stack

Astro (static output), TypeScript strict, Zod, Vitest. Node version in `.nvmrc`. Package manager: npm.

## Commands

```bash
npm ci             # install
npm run dev        # http://localhost:4321
npm run check      # typecheck (astro check)
npm test           # vitest run
npm run build      # static site in dist/
```

There is no lint script yet. `npm run sync:resume` and `npm run screenshots` need external services; do not run them in CI.

## Structure

- `src/pages` routes (`en/` for English), `src/components`, `src/layouts`, `src/lib`, `src/scripts` (client code)
- `src/data` synced resume JSON and tag cache, `src/i18n` strings, `src/styles`
- `tests/` Vitest unit tests (`tests/**/*.test.ts`), `tests/acceptance/<issue>/` acceptance tests
- `scripts/` resume sync and autodeploy checker (Node built-ins), `design/` visual reference, `docs/` notes
- `Dockerfile` (Node build, Caddy runtime), `Dockerfile.autodeploy`, `Caddyfile`

## Conventions

- Branches: `feat/<issue>-<topic>`, `fix/<issue>-<topic>`, `chore/<issue>-<topic>`. Commits: Conventional Commits.
- Labels: `type: feature|bug|chore`, `priority: p1|p2|p3`, `status: ready|in progress|blocked`, `needs: decision`.
- PR template: Why, What changes, How to verify, Watch out for. See `CONTRIBUTING.md`.
- Every user-facing text exists in French and English.
- Never edit an existing test or a committed acceptance test; add a new one.
- A PR changes at most 400 lines, tests excluded.

## Code areas

- Board and Life simulation: `src/lib`, `src/scripts`, `src/components`
- Content and i18n: `src/data`, `src/i18n`, `src/pages`
- Resume sync: `scripts/`, `src/data` (generated; do not edit by hand)

## Protected areas (owner approval required)

`AGENTS.md`, `CODEOWNERS`, `.github/`, `vitest.config.ts`, `Dockerfile*`, `Caddyfile`, `package.json`, `package-lock.json`, `scripts/` (the resume sync runs with the build secrets), `renovate.json`, `.dockerignore`.

## Secrets

Never read or commit `.env`. Build secrets (RxResume, translation keys) live in the deploy platform only.

## Deployment

- Production: https://sliiz.com (Coolify, ARM64 server). Coolify builds `main` with `Dockerfile`.
- A second Coolify application (`Dockerfile.autodeploy`) redeploys when the resume changes.
- Preview per PR: TO CONFIRM with the owner (not configured as far as the repo shows).
- After a push to `main`, the `smoke` workflow checks that production answers and opens an `incident:` issue on failure; the maintainers' tooling handles `incident:` issues and reverts the last merge. Limit: the site exposes no commit SHA, so smoke cannot prove the new commit is the one served; it only checks the site is up.

## Merge checks

- `ci` and `guards`: workflows in this repo.
- `review`: a check run posted on the latest commit by the repository's GitHub App after a review. Required, and only accepted from that App.
- A PR touching a path listed in `CODEOWNERS` also needs the owner's approval on the latest commit (branch protection, code owner review).

