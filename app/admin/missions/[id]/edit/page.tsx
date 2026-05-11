import { notFound } from 'next/navigation';
import Link from 'next/link';
import { MissionForm } from '@/components/mission-form';
import { getMission, updateMission } from '../../actions';
import type { MissionInput } from '@/lib/missions/schema';

export const dynamic = 'force-dynamic';

export default async function EditMissionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const m = await getMission(id);
  if (!m) notFound();

  const handle = async (input: MissionInput) => {
    'use server';
    const result = await updateMission(id, input);
    return result;
  };

  const initial: Partial<MissionInput> = {
    client_id: m.client_id,
    title: m.title,
    pitch: m.pitch,
    one_liner: m.one_liner,
    raise_amount_eur: m.raise_amount_eur,
    raise_stage: m.raise_stage as MissionInput['raise_stage'],
    target_industries: m.target_industries,
    target_geographies: m.target_geographies,
    target_min_ticket: m.target_min_ticket,
    target_max_ticket: m.target_max_ticket,
    traction: m.traction as MissionInput['traction'],
  };

  return (
    <div className="space-y-6">
      <Link
        href={`/admin/missions/${id}`}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Retour à la mission
      </Link>
      <h1 className="text-2xl font-semibold">Modifier la mission</h1>
      <MissionForm initial={initial} submitLabel="Mettre à jour" onSubmit={handle} />
    </div>
  );
}
