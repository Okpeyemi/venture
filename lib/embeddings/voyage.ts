import { z } from 'zod';

import { env } from '@/lib/env';

export type VoyageInputType = 'document' | 'query';

export type VoyageClient = {
  apiKey: string;
  model: string;
  inputType: VoyageInputType;
  fetchImpl?: typeof fetch;
};

export const VOYAGE_MODEL_DIM = 1024;

export function defaultVoyageClient(inputType: VoyageInputType = 'document'): VoyageClient {
  return {
    apiKey: env().VOYAGE_API_KEY,
    model: 'voyage-3',
    inputType,
  };
}

const VoyageResponseSchema = z.object({
  data: z.array(
    z.object({
      embedding: z.array(z.number()),
      index: z.number(),
    }),
  ),
  usage: z.object({ total_tokens: z.number() }).optional(),
});

type VoyageResponse = z.infer<typeof VoyageResponseSchema>;

export async function embedTexts(
  texts: readonly string[],
  client: VoyageClient,
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const fetchImpl = client.fetchImpl ?? fetch;

  const res = await fetchImpl('https://api.voyageai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${client.apiKey}`,
    },
    body: JSON.stringify({
      input: texts,
      model: client.model,
      input_type: client.inputType,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Voyage embeddings request failed: ${res.status} ${res.statusText} — ${body}`);
  }

  const json: VoyageResponse = VoyageResponseSchema.parse(await res.json());
  // Sort by index to preserve input order (Voyage returns indexed entries).
  const sorted = [...json.data].sort((a, b) => a.index - b.index);
  return sorted.map((d) => d.embedding);
}
