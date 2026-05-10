'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ImportProgress } from './import-progress';

export function ImportDropzone({ onFinished }: { onFinished: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (!file) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/import', { method: 'POST', body: fd });
    const json = (await res.json()) as { jobId: string };
    setJobId(json.jobId);
    setSubmitting(false);
  }

  return (
    <div className="space-y-4">
      {!jobId && (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-sm"
          />
          {file && (
            <p className="mt-2 text-xs text-muted-foreground">
              {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB
            </p>
          )}
          <Button onClick={submit} disabled={!file || submitting} className="mt-4">
            {submitting ? 'Upload…' : 'Importer'}
          </Button>
        </div>
      )}

      {jobId && <ImportProgress jobId={jobId} onDone={onFinished} />}
    </div>
  );
}
