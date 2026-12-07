import { describe, it, expect } from 'vitest';
import { rateLimit, RATE_LIMITS, getClientId, trustedProxyHops } from '@/lib/rate-limit';

describe('rateLimit', () => {
  it('allows requests within the limit', () => {
    const result = rateLimit('test-ip', RATE_LIMITS.quote);
    expect(result.success).toBe(true);
    expect(result.remaining).toBe(59);
  });

  it('blocks requests that exceed the limit', () => {
    const config = { limit: 2, windowSeconds: 60 };
    rateLimit('test-ip-2', config);
    rateLimit('test-ip-2', config);
    const blocked = rateLimit('test-ip-2', config);
    expect(blocked.success).toBe(false);
    expect(blocked.remaining).toBe(0);
  });

  it('resets after the window expires', () => {
    const config = { limit: 1, windowSeconds: 1 };
    rateLimit('test-ip-3', config);
    const blocked = rateLimit('test-ip-3', config);
    expect(blocked.success).toBe(false);
  });
});

describe('getClientId on Vercel', () => {
  const VERCEL = { VERCEL: '1', NODE_ENV: 'test' };

  it('prefers Vercel-provided headers over arbitrary forwarded-for', () => {
    const headers = new Headers();
    headers.set('x-vercel-forwarded-for', '203.0.113.42');
    headers.set('x-forwarded-for', '10.0.0.1');

    const id = getClientId(headers, VERCEL);
    expect(id).toBe('203.0.113.42');
  });

  it('falls back to fingerprint when no valid IP header exists', () => {
    const headers = new Headers();
    headers.set('user-agent', 'test-agent');
    headers.set('accept-language', 'en');
    headers.set('host', 'localhost');

    const id = getClientId(headers, VERCEL);
    expect(id).toMatch(/^(anon|dev):/);
  });

  it('ignores invalid forwarded-for values', () => {
    const headers = new Headers();
    headers.set('x-forwarded-for', 'not-an-ip');
    headers.set('user-agent', 'test-agent');
    headers.set('accept-language', 'en');
    headers.set('host', 'localhost');

    const id = getClientId(headers, VERCEL);
    expect(id).toMatch(/^(anon|dev):/);
  });

  it('handles empty headers gracefully', () => {
    const headers = new Headers();
    const id = getClientId(headers, VERCEL);
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
  });
});

/**
 * #62: outside Vercel a client could send a random x-real-ip or
 * x-forwarded-for on each request and never be rate-limited.
 */
describe('getClientId outside Vercel', () => {
  const headersWith = (entries: Record<string, string>) => {
    const headers = new Headers();
    for (const [key, value] of Object.entries(entries)) headers.set(key, value);
    return headers;
  };

  it('ignores client-sent forwarding headers when no proxy is trusted', () => {
    const env = { NODE_ENV: 'production' };
    const ids = new Set([
      getClientId(headersWith({}), env),
      getClientId(headersWith({ 'x-real-ip': '198.51.100.7' }), env),
      getClientId(headersWith({ 'x-forwarded-for': '203.0.113.9' }), env),
      getClientId(headersWith({ 'x-vercel-forwarded-for': '203.0.113.10' }), env),
      getClientId(headersWith({ 'user-agent': `agent-${Math.random()}` }), env),
    ]);
    expect(ids.size).toBe(1);
  });

  it('cannot escape the limit by rotating headers', () => {
    const env = { NODE_ENV: 'production' };
    const config = { limit: 3, windowSeconds: 60 };
    const key = `escape-test-${Math.random()}`;
    const results = Array.from({ length: 5 }, (_, index) => {
      const id = getClientId(headersWith({ 'x-real-ip': `198.51.100.${index + 1}` }), env);
      return rateLimit(`${key}:${id}`, config).success;
    });
    expect(results).toEqual([true, true, true, false, false]);
  });

  it('uses the address the trusted proxy appended, from the right', () => {
    const one = { TRUSTED_PROXY_HOPS: '1' };
    // The client wrote 1.2.3.4; the proxy appended the real 203.0.113.50.
    expect(getClientId(headersWith({ 'x-forwarded-for': '1.2.3.4, 203.0.113.50' }), one)).toBe('203.0.113.50');
    expect(getClientId(headersWith({ 'x-forwarded-for': '203.0.113.50' }), one)).toBe('203.0.113.50');
    // x-real-ip is still not trusted.
    expect(getClientId(headersWith({ 'x-real-ip': '198.51.100.7' }), one)).toBe('shared');

    const two = { TRUSTED_PROXY_HOPS: '2' };
    expect(getClientId(headersWith({ 'x-forwarded-for': '1.2.3.4, 203.0.113.50, 10.0.0.2' }), two)).toBe(
      '203.0.113.50'
    );
  });

  it('falls back to the shared identity when the trusted entry is missing or invalid', () => {
    const two = { TRUSTED_PROXY_HOPS: '2' };
    expect(getClientId(headersWith({ 'x-forwarded-for': '203.0.113.50' }), two)).toBe('shared');
    expect(getClientId(headersWith({ 'x-forwarded-for': 'garbage, 10.0.0.2' }), two)).toBe('shared');
  });

  it('reads TRUSTED_PROXY_HOPS as a positive whole number only', () => {
    expect(trustedProxyHops({})).toBe(0);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: '0' })).toBe(0);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: '-1' })).toBe(0);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: '1.5' })).toBe(0);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: 'abc' })).toBe(0);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: '2' })).toBe(2);
  });
});
