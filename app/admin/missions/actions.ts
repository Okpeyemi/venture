'use server';

import { revalidatePath } from 'next/cache';
import { defaultVoyageClient, embedTexts } from '@/lib/embeddings/voyage';
import {
  type MissionInput,
  MissionInputSchema,
  type MissionStatus,
  SaveShortlistInputSchema,
  type SelectedTarget,
  type TargetPatch,
  TargetPatchSchema,
} from '@/lib/missions/schema';
import { canTransition } from '@/lib/missions/status';
import { adminSupabase } from '@/lib/supabase/admin';

export type MissionListItem = {
  id: string;
  title: string;
  status: MissionStatus;
  raise_stage: string | null;
  raise_amount_eur: number | null;
  client_id: string;
  client_founder_name: string;
  client_startup_name: string;
  created_at: string;
  pitch_embedded: boolean;
};

export type MissionDetail = {
  id: string;
  client_id: string;
  title: string;
  pitch: string;
  one_liner: string | null;
  raise_amount_eur: number | null;
  raise_stage: string | null;
  target_industries: string[];
  target_geographies: string[];
  target_min_ticket: number | null;
  target_max_ticket: number | null;
  traction: Record<string, unknown> | null;
  status: MissionStatus;
  pitch_embedded: boolean;
  created_at: string;
  updated_at: string;
  client_founder_name: string;
  client_startup_name: string;
  shortlist_count: number;
};

const MISSION_COLS =
  'id, client_id, title, pitch, one_liner, raise_amount_eur, raise_stage, target_industries, target_geographies, target_min_ticket, target_max_ticket, traction, status, pitch_embedding, created_at, updated_at';

export async function listMissions(
  opts: { status?: MissionStatus | null } = {},
): Promise<MissionListItem[]> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  let q = sb
    .from('missions')
    .select(
      'id, title, status, raise_stage, raise_amount_eur, client_id, created_at, pitch_embedding, clients ( founder_name, startup_name )',
    )
    .order('created_at', { ascending: false })
    .limit(100);
  if (opts.status) q = q.eq('status', opts.status);
  const { data, error } = await q;
  if (error) throw error;
  return (data as Array<Record<string, unknown>>).map((row) => {
    const client = (row.clients as Record<string, unknown> | null) ?? {};
    return {
      id: row.id as string,
      title: row.title as string,
      status: row.status as MissionStatus,
      raise_stage: (row.raise_stage as string | null) ?? null,
      raise_amount_eur: (row.raise_amount_eur as number | null) ?? null,
      client_id: row.client_id as string,
      client_founder_name: (client.founder_name as string | null) ?? '?',
      client_startup_name: (client.startup_name as string | null) ?? '?',
      created_at: row.created_at as string,
      pitch_embedded: row.pitch_embedding !== null,
    };
  });
}

export async function getMission(id: string): Promise<MissionDetail | null> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('missions')
    .select(`${MISSION_COLS}, clients ( founder_name, startup_name )`)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const client = (row.clients as Record<string, unknown> | null) ?? {};

  const { count: shortlistCount, error: cntErr } = await sb
    .from('mission_targets')
    .select('id', { count: 'exact', head: true })
    .eq('mission_id', id);
  if (cntErr) throw cntErr;

  return {
    id: row.id as string,
    client_id: row.client_id as string,
    title: row.title as string,
    pitch: row.pitch as string,
    one_liner: (row.one_liner as string | null) ?? null,
    raise_amount_eur: (row.raise_amount_eur as number | null) ?? null,
    raise_stage: (row.raise_stage as string | null) ?? null,
    target_industries: (row.target_industries as string[] | null) ?? [],
    target_geographies: (row.target_geographies as string[] | null) ?? [],
    target_min_ticket: (row.target_min_ticket as number | null) ?? null,
    target_max_ticket: (row.target_max_ticket as number | null) ?? null,
    traction: (row.traction as Record<string, unknown> | null) ?? null,
    status: row.status as MissionStatus,
    pitch_embedded: row.pitch_embedding !== null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    client_founder_name: (client.founder_name as string | null) ?? '?',
    client_startup_name: (client.startup_name as string | null) ?? '?',
    shortlist_count: shortlistCount ?? 0,
  };
}

export async function createMission(input: MissionInput): Promise<{ id: string }> {
  const parsed = MissionInputSchema.parse(input);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb
    .from('missions')
    .insert({
      ...parsed,
      status: 'draft',
      target_industries: parsed.target_industries,
      target_geographies: parsed.target_geographies,
    })
    .select('id')
    .single();
  if (error) throw error;
  revalidatePath('/admin/missions');
  return { id: data.id as string };
}

export async function updateMission(
  id: string,
  input: MissionInput,
): Promise<{ pitchChanged: boolean }> {
  const parsed = MissionInputSchema.parse(input);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data: existing, error: getErr } = await sb
    .from('missions')
    .select('pitch')
    .eq('id', id)
    .single();
  if (getErr) throw getErr;
  const pitchChanged = (existing.pitch as string) !== parsed.pitch;
  const patch: Record<string, unknown> = {
    ...parsed,
    updated_at: new Date().toISOString(),
  };
  if (pitchChanged) patch.pitch_embedding = null;
  const { error } = await sb.from('missions').update(patch).eq('id', id);
  if (error) throw error;
  revalidatePath(`/admin/missions/${id}`);
  revalidatePath('/admin/missions');
  return { pitchChanged };
}

export async function updateStatus(id: string, status: MissionStatus): Promise<void> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data: row, error: getErr } = await sb
    .from('missions')
    .select('status')
    .eq('id', id)
    .single();
  if (getErr) throw getErr;
  const from = row.status as MissionStatus;
  if (!canTransition(from, status)) {
    throw new Error(`Transition interdite : ${from} → ${status}`);
  }
  const { error } = await sb.from('missions').update({ status }).eq('id', id);
  if (error) throw error;
  revalidatePath(`/admin/missions/${id}`);
  revalidatePath('/admin/missions');
}

export async function embedPitch(id: string): Promise<void> {
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data, error } = await sb.from('missions').select('pitch').eq('id', id).single();
  if (error) throw error;
  const pitch = (data.pitch as string) ?? '';
  if (pitch.length < 50) {
    throw new Error("Pitch trop court (< 50 chars) — édite la mission avant d'embedder.");
  }
  const [embedding] = await embedTexts([pitch], defaultVoyageClient('document'));
  const { error: updErr } = await sb
    .from('missions')
    .update({ pitch_embedding: embedding })
    .eq('id', id);
  if (updErr) throw updErr;
  revalidatePath(`/admin/missions/${id}`);
}

export async function saveShortlist(
  missionId: string,
  selected: SelectedTarget[],
): Promise<{ inserted: number; updated: number; removed: number }> {
  const parsed = SaveShortlistInputSchema.parse({ mission_id: missionId, selected });
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;

  const { data: existing, error: exErr } = await sb
    .from('mission_targets')
    .select('id, investor_id')
    .eq('mission_id', missionId);
  if (exErr) throw exErr;
  const existingByInvestor = new Map<string, string>(
    (existing as Array<{ id: string; investor_id: string }>).map((r) => [r.investor_id, r.id]),
  );
  const selectedIds = new Set(parsed.selected.map((s) => s.investor_id));

  let inserted = 0;
  let updated = 0;

  if (parsed.selected.length > 0) {
    const rows = parsed.selected.map((s) => ({
      mission_id: missionId,
      investor_id: s.investor_id,
      tier: s.tier,
      score: s.score,
      score_breakdown: s.score_breakdown,
    }));
    const { data: upserted, error: upErr } = await sb
      .from('mission_targets')
      .upsert(rows, { onConflict: 'mission_id,investor_id' })
      .select('investor_id');
    if (upErr) throw upErr;
    for (const r of upserted as Array<{ investor_id: string }>) {
      if (existingByInvestor.has(r.investor_id)) updated += 1;
      else inserted += 1;
    }
  }

  const toDelete = (existing as Array<{ id: string; investor_id: string }>)
    .filter((r) => !selectedIds.has(r.investor_id))
    .map((r) => r.id);

  let removed = 0;
  if (toDelete.length > 0) {
    const { error: delErr } = await sb.from('mission_targets').delete().in('id', toDelete);
    if (delErr) throw delErr;
    removed = toDelete.length;
  }

  revalidatePath(`/admin/missions/${missionId}`);
  revalidatePath(`/admin/missions/${missionId}/targeting`);
  revalidatePath(`/admin/missions/${missionId}/shortlist`);
  return { inserted, updated, removed };
}

export async function updateTarget(targetId: string, patch: TargetPatch): Promise<void> {
  const parsed = TargetPatchSchema.parse(patch);
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;
  const { data: row, error: getErr } = await sb
    .from('mission_targets')
    .select('mission_id')
    .eq('id', targetId)
    .single();
  if (getErr) throw getErr;
  const { error } = await sb
    .from('mission_targets')
    .update({ ...parsed, updated_at: new Date().toISOString() })
    .eq('id', targetId);
  if (error) throw error;
  revalidatePath(`/admin/missions/${row.mission_id}/shortlist`);
}
