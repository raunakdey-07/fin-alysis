/**
 * API response envelopes.
 */

import type { Provenance } from './stock';

export type { Provenance, ConfidenceLevel } from './stock';

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  errorCode?: string;
  message?: string;
  timestamp: string;
  provenance?: Provenance;
  /** The company's name in the stock list. Sent even when nothing else was found. */
  listedName?: string;
  /** Others like it, on a company's figures. Comes from the lists too. */
  peers?: Peers | null;
}

export interface Peers {
  /** Whether they do the same business, or only share the sector. */
  scope: 'industry' | 'sector';
  companies: { symbol: string; name: string }[];
}

export interface StockSearchSuggestion {
  symbol: string;
  displaySymbol: string;
  name: string;
  sector: string;
  industry?: string;
}
