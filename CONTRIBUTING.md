# Contributing to Fin-alysis

## Setup

Use Node 24 and pnpm through Corepack:

```bash
corepack enable
pnpm install --frozen-lockfile
```

## Checks

Run the same checks as CI before opening a pull request:

```bash
pnpm run stocks:validate
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:browser
```

The browser tests in `tests/browser/` open the build in Google Chrome, with stand-ins
for the sites it reads. To use another Chromium, set `BROWSER_PATH` to its program
file. Add one there for anything that depends on focus, timing or layout, which
`pnpm test` cannot see.

Optional checks are available when needed:

```bash
pnpm run check:providers
```

The provider check uses live services and is not part of CI. The smoke test
needs no live services, and CI runs it against the container image. To run it
against a local server:

```bash
scripts/smoke-test.sh http://localhost:3500
```

`deploy/scripts/run-local.sh` serves on port 3500 by default; pass a different
URL when using another port.

## Pull requests

- Work on one issue per pull request and include `Closes #N`.
- Add a test that fails before the fix when the change is behavioral.
- Keep unrelated formatting out of the diff.
- Say whether AI tools helped with the change.

Pull requests are squash-merged.

Never commit `.env` files. Use `.env.example` as the template for local
configuration.
