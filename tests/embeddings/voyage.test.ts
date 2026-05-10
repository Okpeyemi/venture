import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { embedTexts, type VoyageClient } from '@/lib/embeddings/voyage';

describe('voyage embedTexts', () => {
  const fakeFetch = vi.fn();

  beforeEach(() => {
    fakeFetch.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const client: VoyageClient = {
    apiKey: 'pa-test',
    model: 'voyage-3',
    inputType: 'document',
    fetchImpl: fakeFetch as unknown as typeof fetch,
  };

  it('returns embeddings in the same order as the input', async () => {
    fakeFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { embedding: [0.1, 0.2], index: 0 },
            { embedding: [0.3, 0.4], index: 1 },
          ],
          usage: { total_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const out = await embedTexts(['alpha', 'beta'], client);
    expect(out).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
  });

  it('handles out-of-order responses by sorting on index', async () => {
    fakeFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { embedding: [0.3, 0.4], index: 1 },
            { embedding: [0.1, 0.2], index: 0 },
          ],
          usage: { total_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const out = await embedTexts(['alpha', 'beta'], client);
    expect(out).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
  });

  it('throws on non-2xx with status code in the message', async () => {
    fakeFetch.mockResolvedValueOnce(
      new Response('rate limited', { status: 429, statusText: 'Too Many Requests' }),
    );

    await expect(embedTexts(['x'], client)).rejects.toThrow(/429/);
  });
});
