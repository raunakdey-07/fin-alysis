# Data: where it comes from and what happens when it does not

## Sources

| Data | Source | How often it is read |
| --- | --- | --- |
| Share price | Yahoo Finance | Every minute while prices move, every 30 minutes otherwise, on each server |
| Nifty 50, Sensex and the Nifty 50 companies' moves | Yahoo Finance | Every minute while prices move, every 5 minutes otherwise, on each server |
| Sensex official close | BSE's daily index file | Once a session, after the close |
| Company figures | The company's Screener.in page: consolidated when there is one, standalone otherwise | Once a day, for all servers together |
| Headlines | Google News RSS | Once an hour for a company, every 15 minutes for the market, for all servers together |
| Closing prices, for when Yahoo Finance is down | A weekday job that stores them in Redis | 300 companies a run, so each one about every nine weekdays |
| Stock list, and the members of the Nifty 50 and Nifty 500 | NSE's published lists | Weekly, through a reviewed pull request |

"While prices move" means weekdays from 09:15 to 16:00 IST, which includes the
closing auction.

Nothing is read until someone asks for it, and a company that many people open at
once is read once.

## When a source fails

| What fails | What the reader sees |
| --- | --- |
| Yahoo Finance | The last price read, or the last stored close, labelled with its time. A stored close older than three weeks is not used. |
| Screener.in | The figures read last, with their date. A company nobody has opened yet shows its price and says that the figures are missing. |
| Google News | The headlines read last, with the time they were read. With none stored, links to its pages on other sites. |
| BSE | The Sensex's last traded level, and a line saying that the official close can differ. |
| The tone model | A word list reads the headlines, and the page says so. |

Six rules make that work:

1. **A source that refuses is left alone.** The first "too many requests" stops all
   requests to that source for as long as it asks, or for a minute. Google News
   often refuses one search and answers the next, so it takes two refusals in a row.
   (`lib/utils/ask-provider.ts`)
2. **A failure is never stored over a good answer.** When a source did not answer,
   the API returns 503 with whatever the other sources said. The CDN then keeps its
   last good copy instead of storing the gap.
3. **What is on the page stays on the page.** When a refresh brings less than before,
   the page keeps the part that is missing.
4. **A failed request says nothing about a company.** Only a clear "not found" makes
   the app try another listing. A price from BSE is never shown because NSE's failed.
5. **A gap is asked for again.** While the headlines are missing, an open page asks
   once a minute, at any hour, instead of keeping the failure.
6. **One slow source does not hold up the others.** If company figures take longer
   than 0.8 seconds, the page asks for the price by itself and shows it first.

## How a page stays quick

- The first requests leave with the document, before the app's script has loaded.
- The CDN answers from its copy, for up to a day, and fetches a new one behind it.
  The page reads the copy's age, marks an old one, and asks again within seconds.
- The tab keeps what it has read, so Back is instant.
- An open page refreshes every minute while prices move. A tab in the background
  asks for nothing.
- The browser never downloads the stock list. A test follows the page's imports to
  keep it that way.

## Limits on readers

Each connection has a limit per minute: 60 searches, 60 prices, and 30 each of
company, market and news requests. A page that reaches it waits and asks once more
by itself.

## API

| Endpoint | What it returns |
| --- | --- |
| `GET /api/metrics?symbol=RELIANCE` | Price, company figures, scores and reading |
| `GET /api/market` | Nifty 50, Sensex, and the move of every Nifty 50 company |
| `GET /api/nse/quote?symbol=RELIANCE` | The price only |
| `GET /api/nse/search?q=hdfc` | Companies by ticker or name, best match first |
| `GET /api/news?symbol=RELIANCE` | Headlines and tone. Without a symbol, market headlines. |
| `GET /api/health`, `GET /api/health/ready` | Whether the server is up, and which settings it has |
| `GET /api/telemetry` | Counters for Prometheus: requests, cache hits, refusals and fallbacks |

- Every answer has `provenance`: the source, when the data was read, and warnings.
- **503 can carry data.** `PARTIAL_DATA` means that one source did not answer and
  `data` holds the rest.
- A ticker outside the list is refused before any source is asked.

## Details worth knowing

- **P/B is computed** from the current price and the published book value. **P/E** is
  the source's own, over the last twelve months.
- **EPS** is the latest full year's, not the last twelve months', and the date shown
  with the figures is that year's.
- **Consolidated figures** describe the company with its subsidiaries. If a group's
  consolidated page cannot be read, the parent's figures are shown with a warning,
  and the page is tried again within hours. Reliance's standalone P/E is close to
  double its consolidated one.
- **The Sensex** is about 15 minutes late during trading, because Yahoo Finance gets
  BSE's levels late. BSE's own live level is not used, because BSE does not license
  it for open websites. Yahoo Finance also keeps the last traded level after the
  close: 82,756.25 on 22 December 2026, against an official 82,831.56. That is why
  the close is read from BSE.
- **Gainers and losers** are among the Nifty 50. Across all of NSE the list is mostly
  very small companies at their daily price limit.
- **SME listings** are not covered.
- **There is no BSE link** for a company, because BSE uses a number that the stock
  list does not carry.
