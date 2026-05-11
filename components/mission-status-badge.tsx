'use client';

import { useTransition } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { MissionStatus } from '@/lib/missions/schema';
import { nextStatuses, STATUS_COLOR, STATUS_LABEL } from '@/lib/missions/status';

export function MissionStatusBadge({ status }: { status: MissionStatus }) {
  return (
    <Badge variant="outline" className={STATUS_COLOR[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function MissionStatusDropdown({
  status,
  onChange,
}: {
  status: MissionStatus;
  onChange: (next: MissionStatus) => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();
  const options = nextStatuses(status);

  return (
    <Select
      value={status}
      disabled={pending}
      onValueChange={(value) => {
        startTransition(async () => {
          try {
            await onChange(value as MissionStatus);
            toast.success(`Statut → ${STATUS_LABEL[value as MissionStatus]}`);
          } catch (e) {
            toast.error(`Échec : ${(e as Error).message}`);
          }
        });
      }}
    >
      <SelectTrigger className="w-[200px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((s) => (
          <SelectItem key={s} value={s}>
            {STATUS_LABEL[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
