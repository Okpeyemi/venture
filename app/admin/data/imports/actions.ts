'use server';

import { adminSupabase } from '@/lib/supabase/admin';

export type ImportBatch = {
  id: string;
  filename: string;
  row_count: number | null;
  inserted_count: number;
  updated_count: number;
  skipped_count: number;
  created_at: string;
};

export async function listImportBatches(): Promise<ImportBatch[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('import_batches')
    .select('id, filename, row_count, inserted_count, updated_count, skipped_count, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as ImportBatch[];
}
