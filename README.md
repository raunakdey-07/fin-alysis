# Fin-alysis

[![CI](https://github.com/raunakdey-07/fin-alysis/actions/workflows/ci.yml/badge.svg)](https://github.com/raunakdey-07/fin-alysis/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0f766e.svg)](LICENSE)

**Read an Indian listed company from its published numbers, and see where every number came from.**

**Live: [fin-alysis.vercel.app](https://fin-alysis.vercel.app)**. Try
[ITC](https://fin-alysis.vercel.app/?symbol=ITC),
[TCS](https://fin-alysis.vercel.app/?symbol=TCS),
[HDFC Bank](https://fin-alysis.vercel.app/?symbol=HDFCBANK) or
[Vodafone Idea](https://fin-alysis.vercel.app/?symbol=IDEA).

[![Fin-alysis: read an NSE company from published numbers](https://fin-alysis.vercel.app/opengraph-image)](https://fin-alysis.vercel.app)

## Why it exists

Figures about Indian companies are easy to find. It is harder to tell what they
mean. Is a P/E of 40 high? For a bank, yes. For an exchange, no. How old is the
price? What was left out? Many sites answer with a score and do not show how they
got it.

Fin-alysis covers more than 2,600 companies on NSE and answers three questions
about each one:

1. **What does it cost now?** The price, the time it was recorded, and where it
   sits in its year.
2. **How do its figures compare with its own sector?** Two scores, written out as
   a sum. You can drag any figure to see how the score would change.
3. **What is being written about it?** Recent headlines, one per story, and
   whether they read positive or negative.

The front page does the same for the market: the Nifty 50, the Sensex, every
Nifty 50 company by its move, and market news.

Fin-alysis is an educational project. It is not registered with SEBI as an investment
adviser or research analyst. It gives no advice, targets, predictions or opinions on any
share, and nothing in it is a recommendation to buy, sell or hold.

## What it promises

| Promise | How it is kept |
| --- | --- |
| **Nothing is invented** | A figure that was not published is named as missing. It never becomes a zero or an average. |
| **Nothing old looks new** | Every price carries the time the exchange recorded it. An older one is labelled as older. |
| **Every score can be checked** | The page prints the sum ("50 to start, +18 ROE, +10 ROCE") and draws the bands behind it. It says when a reading is a close call. |
| **A source that fails does not empty the page** | The last good reading stays, with its time. See [what happens when a source fails](docs/data.md#when-a-source-fails). |
| **Every company links to its sources** | Screener.in, Yahoo Finance and the company's NSE page. |

## How it works

### When someone opens a page

```mermaid
%%{init: {"flowchart": {"rankSpacing": 28, "nodeSpacing": 28}}}%%
flowchart LR
  Reader["Reader's<br/>browser"] --> CDN["Vercel CDN<br/>recent answers"]
  CDN --> Server
  subgraph Server["Next.js server"]
    Market["Market summary"]
    Price["Share price"]
    Figures["Company figures<br/>and their scores"]
    News["Headlines<br/>and their tone"]
    Search["Search and<br/>similar companies"]
  end
  Market --> BSE["BSE<br/>Sensex close"]
  Market --> Yahoo["Yahoo Finance<br/>prices"]
  Price --> Yahoo
  Price -.->|"if Yahoo<br/>is down"| Redis[("Redis<br/>saved closes")]
  Figures --> Day[("Shared cache<br/>figures")] --> Screener["Screener.in"]
  News --> Hour[("Shared cache<br/>headlines")] --> Google["Google News"]
  Search --> List[("Stock list<br/>part of the app")]
```

An arrow means "asks", so read it from left to right. Each part asks the next one only
when it has no recent answer of its own.

- **Scores** are arithmetic on five published figures against
  [14 sets of sector bands](docs/scoring.md). There is no model and no hidden weight.
- **News tone** is read by a small language model that runs on the server. No
  headline is sent to an AI service. On 2,450 Indian financial headlines labelled
  by people, it reads 82% correctly. The word list it replaced read 58%. The
  [model card](lib/sentiment/model/README.md) has the tests and the limits.
- **Search** understands how people type: "hdfc", "l&t", "zomato", "itc share price".

### What runs without a reader

```mermaid
%%{init: {"flowchart": {"rankSpacing": 28, "nodeSpacing": 28}}}%%
flowchart LR
  Yahoo["Yahoo Finance"] --> Close["Closing-price job<br/>weekdays 16:15"] --> Redis[("Redis<br/>saved closes")]
  NSE["NSE's lists"] --> Sync["Stock list sync<br/>Mondays 06:53"] --> PR["Pull request"]
  Change["Any other change"] --> PR
  PR --> CI["CI<br/>tests, build,<br/>container"] --> Merge["Merge by hand,<br/>then Vercel<br/>puts it live"]
  Live["Live site"] --> Check["Live check<br/>weekdays 17:49"] --> Issue["GitHub issue<br/>if data is missing"]
  Platform["Local platform<br/>in deploy/"] --> Kube["Kubernetes test<br/>monthly"]
```

An arrow means "then". Times are in India (IST).

- **The closing-price job** keeps a spare copy. It saves the closing prices of 300
  companies each weekday, so a full round takes about nine weekdays. The site reads
  them only when Yahoo Finance is down. On a normal day, today's close comes straight
  from Yahoo Finance.
- **The stock list sync** brings new listings and removals from NSE. It opens a pull
  request and never pushes to `main`.
- **CI** runs every check, opens the site in a browser, and builds and tests the
  container, on each pull request.
- **The live check** asks the live site for its health, prices, figures, news and the
  Sensex's close. It opens an issue when one is missing and closes it when it is back.
- **The local platform** runs the same app in Docker or Kubernetes, with Prometheus
  reading its counters. The live site does not use it.

### Quick, and polite to its sources

The data comes from free public sources that refuse a site which asks too often.
So the site asks rarely and shows what it has at once.

- Prices do not wait for news, or for company figures that take long to read.
- For up to a day, the CDN answers with its last copy and fetches a new one behind
  it. The page marks an old copy and replaces it within seconds.
- While the market trades, prices are at most a few minutes old, and an open page
  refreshes itself every minute.
- Company figures are read once a day and headlines once an hour, for all servers
  together.
- A source that refuses is left alone for as long as it asks.

[Sources, timings and failure behaviour](docs/data.md) has the details.

## Run it

You need Node 24 and pnpm. Everything works without keys or accounts.

```bash
pnpm install
pnpm dev          # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `pnpm test` | About 1,000 tests. None needs the network. |
| `pnpm lint` and `pnpm typecheck` | Must pass with no warnings. |
| `pnpm build` | The production build. |
| `pnpm test:browser` | Opens that build in Google Chrome, at desktop and phone width. Needs no network. |
| `pnpm run check:providers` | Asks the real sources whether their pages can still be read. |
| `pnpm stocks:sync` | Updates the stock list from NSE. |

Two settings are optional: `CRON_SECRET` and `KV_REDIS_URL` turn on the job that
saves closing prices. [Operations](docs/operations.md) explains them.

## Find your way around

| Folder | What is in it |
| --- | --- |
| `app/` | The page and the API routes |
| `components/` | What the reader sees: `market/` for the front page, `home/` for a company |
| `lib/metrics/` | The scores and the sector bands |
| `lib/yahoo/`, `lib/fundamentals/`, `lib/sentiment/`, `lib/bse/` | One folder for each source |
| `lib/market/`, `lib/nse/` | The market reading, and the price with its fallbacks |
| `data/` | The stock list and the members of the Nifty 50 and Nifty 500 |
| `deploy/` | Container, Kubernetes, Helm, Terraform and monitoring, all local and free |

| Read more | |
| --- | --- |
| [Scoring](docs/scoring.md) | Every band, rule and assumption behind the scores |
| [Data](docs/data.md) | Sources, refresh times, failures, and the API |
| [Operations](docs/operations.md) | Settings, scheduled jobs, live checks and deployment |
| [Local platform](deploy/README.md) | Running it in a container or a Kubernetes cluster |
| [Contributing](CONTRIBUTING.md) | How to propose a change |

## What it cannot do

- It does not judge management, accounting, competition or growth, and it does not
  estimate a fair price. The pages it reads do not publish those.
- The scores are coarse on purpose. They say where a figure falls against its
  sector, not how good the company is.
- Debt is not shown, because the pages it reads do not publish it.
- While the market trades, the Sensex is about 15 minutes late, and the page says
  so. The Nifty 50 and share prices are not.
- Tone is read from the headline, not the article, and it is sometimes wrong. Each
  headline shows how it was read.
- The data comes from public pages, not from a licensed feed. Check anything that
  matters against the company's own filings.

Built with Next.js 16, React 19, TypeScript and Tailwind CSS 4. MIT licensed, see
[LICENSE](LICENSE).
