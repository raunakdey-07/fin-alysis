# Running it

## Settings

Copy `.env.example` to `.env.local`. None is needed to try the app.

| Variable | Needed for | What it is |
| --- | --- | --- |
| `CRON_SECRET` | The closing-price job | The token the job must present. Without it the job answers 503 and does not run. |
| `KV_REDIS_URL` | The closing-price job | Where the closes are stored. `REDIS_URL` works too. |
| `NEXT_PUBLIC_SITE_URL` | Your own address | Used in links and the sitemap. Defaults to the live site. |
| `TRUSTED_PROXY_HOPS` | Running behind your own proxy | How many proxies add to `X-Forwarded-For`. Not needed on Vercel. |

Outside Vercel, with `TRUSTED_PROXY_HOPS` unset, forwarding headers are ignored
because the reader can write them. All readers then share one limit.

## Deployment

The site runs on Vercel. `vercel.json` sets the install command to
`pnpm install --frozen-lockfile`, which takes priority over the one in the project's
settings. With npm, Vercel would ignore `pnpm-lock.yaml` and deploy versions that CI
never tested. The build log should end its install step with `using pnpm v10`.

Node is pinned to 24, in `package.json`, CI and the container.

To run it in a container or a local Kubernetes cluster, see
[`deploy/`](../deploy/README.md).

## Is the data still arriving?

Tests use stored pages, so they stay green when a source changes its layout. Two
other checks cover that:

- **The live check** (`.github/workflows/live-check.yml`) runs every weekday after
  the close. It asks the live site for its settings, a price, company figures, news
  and the Sensex's close. When one is missing it opens an issue, and it closes the
  issue when the data is back. Run it by hand from the Actions tab, or with
  `node scripts/check-live-site.mjs`.
- **`pnpm run check:providers`** reads the real pages with the real parsers. It is not
  in CI, because a source having a bad day should not turn a pull request red. Run
  it when something looks wrong.

Stored company figures could hide a broken source, so the live check also looks at
when they were read. Over two days old means that reading them has stopped working.

## The closing-price job

`vercel.json` runs `/api/cron/update-prices` at 10:45 UTC, Monday to Friday. Each run
reads 300 companies, starting where the last run stopped, and adds them to the
stored closes. A full round takes about nine weekdays. A close older than three weeks
is not used, and one without a readable time is refused.

## The stock list

`.github/workflows/stocks-sync.yml` runs every Monday at 06:53 IST, and from the
Actions tab. It opens or updates one pull request with what was added, removed or
could not be given a sector.

- **New companies** get their industry from their Screener.in page. In its first days a
  company may have none there. It then goes under "Other", is named in the pull
  request, and is looked up again on every run until it has one. To set a sector by
  hand, use `SECTOR_OVERRIDES` in `scripts/sync-nse-symbols.mjs`.
- **Rights entitlements** (symbols ending in `-RE`) are left out. They are short-lived
  rights to buy shares, not companies.
- **Renamed companies** keep the old name as a search word.
- **Nifty 50 and Nifty 500 members** are refreshed in the same run. NSE changes them in
  March and September. The 500 decide which companies a page names as "In the same
  industry"; the rule is in `lib/peers.ts`.
- **If NSE's list comes back under 90% of the current one**, nothing is written.
- **If a test fails, no pull request opens** and the stock list stays as it was. Read
  the log for the new company behind it: it may have found a real fault. Fix that on
  `main`, then run the workflow again.
- **The workflow needs** "Allow GitHub Actions to create and approve pull requests"
  under Settings, Actions, General.
- **CI waits for you** on a pull request opened by a workflow. Press "Approve
  workflows to run" on it, and again if the sync updates it.

By hand:

```bash
pnpm run stocks:sync --dry-run   # show what would change
pnpm run stocks:sync
pnpm run stocks:validate
```
