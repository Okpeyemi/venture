'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { type ClientInput, ClientInputSchema } from '@/lib/missions/schema';

type Props = {
  initial?: Partial<ClientInput>;
  submitLabel: string;
  onSubmit: (input: ClientInput) => Promise<{ id: string } | undefined>;
};

export function ClientForm({ initial, submitLabel, onSubmit }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});

  function handleSubmit(formData: FormData) {
    const raw = {
      founder_name: String(formData.get('founder_name') ?? ''),
      startup_name: String(formData.get('startup_name') ?? ''),
      startup_website: String(formData.get('startup_website') ?? ''),
      contact_email: String(formData.get('contact_email') ?? ''),
      notes: String(formData.get('notes') ?? ''),
    };
    const parsed = ClientInputSchema.safeParse(raw);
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
        toast.success('Client enregistré');
        if (result && 'id' in result) router.push(`/admin/clients/${result.id}`);
        else router.refresh();
      } catch (e) {
        toast.error(`Échec : ${(e as Error).message}`);
      }
    });
  }

  return (
    <form action={handleSubmit} className="max-w-xl space-y-4">
      <Field id="founder_name" label="Nom du fondateur" error={errors.founder_name}>
        <Input
          id="founder_name"
          name="founder_name"
          defaultValue={initial?.founder_name ?? ''}
          required
          autoFocus
        />
      </Field>

      <Field id="startup_name" label="Nom de la startup" error={errors.startup_name}>
        <Input
          id="startup_name"
          name="startup_name"
          defaultValue={initial?.startup_name ?? ''}
          required
        />
      </Field>

      <Field id="startup_website" label="Site web (optionnel)" error={errors.startup_website}>
        <Input
          id="startup_website"
          name="startup_website"
          type="url"
          placeholder="https://"
          defaultValue={initial?.startup_website ?? ''}
        />
      </Field>

      <Field id="contact_email" label="Email de contact (optionnel)" error={errors.contact_email}>
        <Input
          id="contact_email"
          name="contact_email"
          type="email"
          defaultValue={initial?.contact_email ?? ''}
        />
      </Field>

      <Field id="notes" label="Notes internes (optionnel)" error={errors.notes}>
        <Textarea id="notes" name="notes" rows={3} defaultValue={initial?.notes ?? ''} />
      </Field>

      <div className="flex gap-2">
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
