import { embedBatched } from '@/lib/embeddings/batch';
import { adminSupabase } from '@/lib/supabase/admin';

(async () => {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const PAGE = 1000;
  const candidates: { id: string; description: string }[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await sb
      .from('investors')
      .select('id, description')
      .is('description_emb', null)
      .not('description', 'is', null)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as { id: string; description: string | null }[];
    if (rows.length === 0) break;
    for (const r of rows) {
      if (r.description && r.description.length > 30) {
        candidates.push({ id: r.id, description: r.description });
      }
    }
    if (rows.length < PAGE) break;
    from += PAGE;
  }
  console.log(`fetched ${candidates.length} candidates needing embedding`);

  if (candidates.length === 0) {
    console.log('nothing to do');
    return;
  }

  const start = Date.now();
  let embedded = 0;
  const PERSIST_CONCURRENCY = 10;
  await embedBatched(
    candidates.map((c) => ({ id: c.id, text: c.description })),
    async (batchOut) => {
      for (let i = 0; i < batchOut.length; i += PERSIST_CONCURRENCY) {
        const wave = batchOut.slice(i, i + PERSIST_CONCURRENCY);
        await Promise.all(
          wave.map(({ id, vec }) =>
            sb.from('investors').update({ description_emb: vec }).eq('id', id),
          ),
        );
      }
      embedded += batchOut.length;
      const pct = ((embedded / candidates.length) * 100).toFixed(1);
      console.log(`embed ${embedded}/${candidates.length} (${pct}%)`);
    },
  );
  console.log(
    `✓ done — ${embedded}/${candidates.length} embedded in ${((Date.now() - start) / 1000).toFixed(1)}s`,
  );
})();
