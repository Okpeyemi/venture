'use client';

import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { type ClientListItem, createClient, listClients } from '@/app/admin/clients/actions';
import { ClientForm } from '@/components/client-form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type Props = {
  value: string | null;
  onChange: (clientId: string) => void;
};

export function ClientCombobox({ value, onChange }: Props) {
  const [clients, setClients] = useState<ClientListItem[]>([]);
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();

  useEffect(() => {
    startTransition(async () => {
      try {
        setClients(await listClients());
      } catch (e) {
        toast.error(`Impossible de charger les clients : ${(e as Error).message}`);
      }
    });
  }, []);

  return (
    <div className="flex items-center gap-2">
      <Select value={value ?? undefined} onValueChange={onChange}>
        <SelectTrigger className="flex-1">
          <SelectValue placeholder="— Sélectionne un client —" />
        </SelectTrigger>
        <SelectContent>
          {clients.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.founder_name} · {c.startup_name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline">
            + Nouveau
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouveau client</DialogTitle>
          </DialogHeader>
          <ClientForm
            submitLabel="Créer"
            onSubmit={async (input) => {
              const result = await createClient(input);
              const fresh = await listClients();
              setClients(fresh);
              onChange(result.id);
              setOpen(false);
              return result;
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
