'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { updateTarget } from '@/app/admin/missions/actions';
import { Textarea } from '@/components/ui/textarea';

type Props = {
  targetId: string;
  initial: string | null;
  fieldName: 'consultant_angle' | 'consultant_notes';
  placeholder: string;
  rows?: number;
};

export function ConsultantAngleEditor({
  targetId,
  initial,
  fieldName,
  placeholder,
  rows = 4,
}: Props) {
  const [value, setValue] = useState(initial ?? '');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const lastSavedRef = useRef(initial ?? '');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (value === lastSavedRef.current) {
      setStatus('idle');
      return;
    }
    setStatus('saving');
    timerRef.current = setTimeout(async () => {
      try {
        await updateTarget(targetId, { [fieldName]: value || null });
        lastSavedRef.current = value;
        setStatus('saved');
        setTimeout(() => setStatus('idle'), 1200);
      } catch (e) {
        setStatus('error');
        toast.error(`Sauvegarde échouée : ${(e as Error).message}`);
      }
    }, 800);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [value, targetId, fieldName]);

  return (
    <div className="space-y-1">
      <Textarea
        rows={rows}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className="font-normal"
      />
      <p className="text-right text-xs text-muted-foreground">
        {value.length} chars · {status === 'saving' && 'sauvegarde…'}
        {status === 'saved' && 'sauvegardé ✓'}
        {status === 'error' && 'erreur'}
      </p>
    </div>
  );
}
