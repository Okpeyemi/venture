import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { type NextRequest, NextResponse } from 'next/server';
import { type PipelineEvent, runImport } from '@/lib/importer/pipeline';

// In-memory job registry. Single-instance only — Plan 5 will move to Redis.
const jobs = new Map<string, AsyncGenerator<PipelineEvent, void, unknown>>();

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'no file' }, { status: 400 });
  }

  const tmpDir = path.join(os.tmpdir(), 'venture-imports');
  await mkdir(tmpDir, { recursive: true });
  const tmpPath = path.join(tmpDir, `${Date.now()}-${file.name}`);
  await writeFile(tmpPath, Buffer.from(await file.arrayBuffer()));

  const jobId = crypto.randomUUID();
  jobs.set(jobId, runImport(tmpPath));

  return NextResponse.json({ jobId });
}

/** @internal — consumed by the SSE route in [batchId]/progress/route.ts */
export function _getJob(jobId: string) {
  return jobs.get(jobId);
}

/** @internal — clean up after streaming completes */
export function _deleteJob(jobId: string) {
  jobs.delete(jobId);
}
