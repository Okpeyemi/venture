import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { defaultVoyageClient, embedTexts } from '@/lib/embeddings/voyage';
import { adminSupabase } from '@/lib/supabase/admin';

const Body = z.object({
  q: z.string().min(2),
  limit: z.number().int().positive().max(100).default(50),
});

export async function POST(request: NextRequest) {
  const json = await request.json().catch(() => null);
  const parsed = Body.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  const { q, limit } = parsed.data;

  // Embed the query (input_type = 'query', not 'document')
  const [vec] = await embedTexts([q], defaultVoyageClient('query'));

  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb.rpc('match_investors', {
    query_embedding: vec,
    match_count: limit,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ rows: data });
}
