import { NextRequest, NextResponse } from 'next/server';
import { failure, guardRateLimit } from '@/lib/api';
import { logDetail } from '@/lib/errors';
import { priceClock } from '@/lib/format';
import { getMarket } from '@/lib/market';
import type { MarketPayload } from '@/lib/market/summary';
import type { ApiResponse } from '@/types';

export async function GET(request: NextRequest) {
  const limited = guardRateLimit(request, 'market');
  if (limited) return limited;

  try {
    const { market, provenance } = await getMarket();
    // The last reading, standing in for an answer. Sent as an error, so the CDN
    // keeps its own copy and asks again instead of storing this one.
    const outage = market === null || Boolean(market.stale);
    const body: ApiResponse<MarketPayload | null> = {
      success: !outage,
      data: market,
      timestamp: new Date().toISOString(),
      provenance,
      ...(!outage ? {} : { error: 'Market figures could not be retrieved right now.', errorCode: 'DATA_UNAVAILABLE' }),
    };

    return NextResponse.json(body, {
      status: outage ? 503 : 200,
      headers: {
        // Shared by every visitor, so a busy minute costs the provider one read.
        // For up to a day the CDN answers at once with its last copy and fetches
        // a new one behind it. The page marks an old copy and asks again.
        'Cache-Control': outage
          ? 'no-store'
          : priceClock(Date.now()).moving
            ? 'public, s-maxage=60, stale-while-revalidate=86400, stale-if-error=86400'
            : 'public, s-maxage=300, stale-while-revalidate=86400, stale-if-error=86400',
      },
    });
  } catch (error) {
    console.warn(logDetail('market', error));
    return failure(500, 'Market figures could not be retrieved right now.', 'INTERNAL_ERROR');
  }
}
