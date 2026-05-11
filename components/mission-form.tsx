'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ClientCombobox } from '@/components/client-combobox';
import {
  MissionInputSchema,
  RAISE_STAGES,
  type MissionInput,
} from '@/lib/missions/schema';

type Props = {
  initial?: Partial<MissionInput>;
  defaultClientId?: string | null;
  submitLabel: string;
  onSubmit: (input: MissionInput) => Promise<{ id: string } | { pitchChanged: boolean } | void>;
};

const STAGE_LABEL: Record<(typeof RAISE_STAGES)[number], string> = {
  pre_seed: 'Pre-seed',
  seed: 'Seed',
  series_a: 'Series A',
  series_b: 'Series B',
  series_c: 'Series C',
  growth: 'Growth',
};

export function MissionForm({ initial, defaultClientId, submitLabel, onSubmit }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [clientId, setClientId] = useState<string | null>(
    (initial?.client_id as string | undefined) ?? defaultClientId ?? null,
  );
  const [raiseStage, setRaiseStage] = useState<string>(
    (initial?.raise_stage as string | undefined) ?? '',
  );

  function commaList(name: string, fd: FormData): string[] {
    return String(fd.get(name) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  function num(name: string, fd: FormData): number | null {
    const v = String(fd.get(name) ?? '').trim();
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function handleSubmit(formData: FormData) {
    if (!clientId) {
      setErrors({ client_id: 'Sélectionne un client' });
      return;
    }
    const headline = String(formData.get('traction_headline') ?? '').trim();
    const traction = headline ? { headline } : null;
    const raw: MissionInput = {
      client_id: clientId,
      title: String(formData.get('title') ?? ''),
      pitch: String(formData.get('pitch') ?? ''),
      one_liner: String(formData.get('one_liner') ?? '') || null,
      raise_amount_eur: num('raise_amount_eur', formData),
      raise_stage: (raiseStage || null) as MissionInput['raise_stage'],
      target_industries: commaList('target_industries', formData),
      target_geographies: commaList('target_geographies', formData).map((g) => g.toUpperCase()),
      target_min_ticket: num('target_min_ticket', formData),
      target_max_ticket: num('target_max_ticket', formData),
      traction,
    };
    const parsed = MissionInputSchema.safeParse(raw);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0];
        if (typeof k === 'string') fieldErrors[k] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await onSubmit(parsed.data);
        toast.success('Mission enregistrée');
        if (result && 'id' in result) {
          // Fire-and-forget pitch embedding via the API route (Task 14).
          fetch(`/api/missions/${result.id}/embed`, { method: 'POST' }).catch(() => {});
          router.push(`/admin/missions/${result.id}/targeting`);
        } else {
          router.refresh();
        }
      } catch (e) {
        toast.error(`Échec : ${(e as Error).message}`);
      }
    });
  }

  return (
    <form action={handleSubmit} className="max-w-2xl space-y-4">
      <Field id="client_id" label="Client" error={errors.client_id}>
        <ClientCombobox value={clientId} onChange={setClientId} />
      </Field>

      <Field id="title" label="Titre de la mission" error={errors.title}>
        <Input
          id="title"
          name="title"
          required
          placeholder="ex: Acme · Series A · 5M€"
          defaultValue={initial?.title ?? ''}
        />
      </Field>

      <Field
        id="pitch"
        label="Pitch (≥ 50 caractères, utilisé pour l'embedding)"
        error={errors.pitch}
      >
        <Textarea
          id="pitch"
          name="pitch"
          required
          rows={6}
          placeholder="Décris la startup, son marché, sa traction, ce qui la rend différente. ~150-300 mots."
          defaultValue={initial?.pitch ?? ''}
        />
      </Field>

      <Field id="one_liner" label="One-liner (optionnel, ≤ 200 chars)" error={errors.one_liner}>
        <Input
          id="one_liner"
          name="one_liner"
          maxLength={200}
          defaultValue={initial?.one_liner ?? ''}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="raise_amount_eur"
          label="Montant levée (EUR)"
          error={errors.raise_amount_eur}
        >
          <Input
            id="raise_amount_eur"
            name="raise_amount_eur"
            type="number"
            min={1}
            placeholder="ex: 5000000"
            defaultValue={initial?.raise_amount_eur ?? ''}
          />
        </Field>
        <Field id="raise_stage" label="Stage" error={errors.raise_stage}>
          <Select value={raiseStage || undefined} onValueChange={setRaiseStage}>
            <SelectTrigger id="raise_stage">
              <SelectValue placeholder="— Choisis —" />
            </SelectTrigger>
            <SelectContent>
              {RAISE_STAGES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STAGE_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field
        id="target_industries"
        label="Industries cibles (séparées par virgule)"
        error={errors.target_industries}
      >
        <Input
          id="target_industries"
          name="target_industries"
          placeholder="ex: fintech, saas, ai"
          defaultValue={initial?.target_industries?.join(', ') ?? ''}
        />
      </Field>

      <Field
        id="target_geographies"
        label="Géographies cibles (codes ISO2 séparés par virgule)"
        error={errors.target_geographies}
      >
        <Input
          id="target_geographies"
          name="target_geographies"
          placeholder="ex: FR, DE, GB"
          defaultValue={initial?.target_geographies?.join(', ') ?? ''}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="target_min_ticket" label="Ticket min (EUR)" error={errors.target_min_ticket}>
          <Input
            id="target_min_ticket"
            name="target_min_ticket"
            type="number"
            min={1}
            placeholder="ex: 100000"
            defaultValue={initial?.target_min_ticket ?? ''}
          />
        </Field>
        <Field id="target_max_ticket" label="Ticket max (EUR)" error={errors.target_max_ticket}>
          <Input
            id="target_max_ticket"
            name="target_max_ticket"
            type="number"
            min={1}
            placeholder="ex: 2000000"
            defaultValue={initial?.target_max_ticket ?? ''}
          />
        </Field>
      </div>

      <Field
        id="traction_headline"
        label="Traction (1 phrase, optionnel)"
        error={errors.traction}
      >
        <Input
          id="traction_headline"
          name="traction_headline"
          placeholder="ex: ARR 250k€, +15%/mois, 32 clients"
          defaultValue={
            (initial?.traction as { headline?: string } | null | undefined)?.headline ?? ''
          }
        />
      </Field>

      <div className="flex gap-2 pt-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Enregistrement…' : submitLabel}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
