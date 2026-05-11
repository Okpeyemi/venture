'use server';

import { revalidatePath } from 'next/cache';
import { ClientInputSchema, type ClientInput } from '@/lib/missions/schema';
import { adminSupabase } from '@/lib/supabase/admin';

export type ClientListItem = {
  id: string;
  founder_name: string;
  startup_name: string;
  contact_email: string | null;
  startup_website: string | null;
  notes: string | null;
  created_at: string;
};

export async function listClients(): Promise<ClientListItem[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('clients')
    .select('id, founder_name, startup_name, contact_email, startup_website, notes, created_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as ClientListItem[];
}

export async function getClient(id: string): Promise<ClientListItem | null> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('clients')
    .select('id, founder_name, startup_name, contact_email, startup_website, notes, created_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return (data as ClientListItem | null) ?? null;
}

export async function createClient(input: ClientInput): Promise<{ id: string }> {
  const parsed = ClientInputSchema.parse(input);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('clients')
    .insert({
      ...parsed,
      startup_website: parsed.startup_website || null,
      contact_email: parsed.contact_email || null,
    })
    .select('id')
    .single();
  if (error) throw error;
  revalidatePath('/admin/clients');
  return { id: data.id as string };
}

export async function updateClient(id: string, input: ClientInput): Promise<void> {
  const parsed = ClientInputSchema.parse(input);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { error } = await sb
    .from('clients')
    .update({
      ...parsed,
      startup_website: parsed.startup_website || null,
      contact_email: parsed.contact_email || null,
    })
    .eq('id', id);
  if (error) throw error;
  revalidatePath('/admin/clients');
  revalidatePath(`/admin/clients/${id}`);
}
