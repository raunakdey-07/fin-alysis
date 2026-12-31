/**
 * The longest search that is answered, in characters. The longest company name on
 * NSE has 60, and people add words like "share price today".
 *
 * Every word of a search is compared with every company, so without a limit one
 * very long text kept the server busy for half a minute.
 */
export const MAX_QUERY_LENGTH = 100;
