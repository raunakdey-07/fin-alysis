/**
 * The page's first requests, sent before its script has arrived.
 *
 * The page asks for its figures once React is running. On a slow phone that was
 * two seconds after the page opened, two seconds in which the providers could
 * already have been answering. So a few lines in the document itself ask at
 * once, and the page picks the answers up when it is ready for them.
 */

export interface PageUrls {
  figures: string;
  news: string;
}

export const MARKET_URLS: PageUrls = { figures: "/api/market", news: "/api/news" };

export function companyUrls(ticker: string): PageUrls {
  const symbol = encodeURIComponent(ticker);
  return { figures: `/api/metrics?symbol=${symbol}`, news: `/api/news?symbol=${symbol}&limit=8` };
}

/** The price alone, for when the company's figures keep it waiting. */
export const priceUrl = (ticker: string) => `/api/nse/quote?symbol=${encodeURIComponent(ticker)}`;

type EarlyWindow = { __early?: Record<string, Promise<Response>> };

/**
 * It also marks the document when the address names a company. The document is
 * the same file for every address and starts as the market page, so without the
 * mark a shared link to a company opened under the market's headline.
 *
 * Plain JavaScript, because it runs before any of the app's code. It reads the
 * address the way `symbolFromSearch` does, and a test holds the two together.
 */
export const EARLY_REQUESTS_SCRIPT = `(function(){try{
if(location.pathname!=="/")return;
var q=new URLSearchParams(location.search).get("symbol"),u=["${MARKET_URLS.figures}","${MARKET_URLS.news}"];
if(q){var s=q.toUpperCase().trim().replace(/\\.NSE?$/i,"").replace(/\\.BO$/i,"");
if(/^[A-Z0-9&\\-]{1,20}$/.test(s)){document.documentElement.setAttribute("data-company","");s=encodeURIComponent(s);u=["/api/metrics?symbol="+s,"/api/news?symbol="+s+"&limit=8"]}}
var e=window.__early={};u.forEach(function(x){e[x]=fetch(x);e[x].catch(function(){})});
}catch(_){}})()`;

/** The answer already on its way for this address, once. */
export function takeEarlyRequest(url: string): Promise<Response> | null {
  if (typeof window === "undefined") return null;
  const early = (window as unknown as EarlyWindow).__early;
  const found = early?.[url] ?? null;
  if (found) delete early![url];
  return found;
}
