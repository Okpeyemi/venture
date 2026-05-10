'use client';

import { useEffect, useState, useTransition } from 'react';
import { ImportDropzone } from '@/components/import-dropzone';
import { type ImportBatch, listImportBatches } from './actions';

export default function ImportsPage() {
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [, startTransition] = useTransition();

  const refresh = () => {
    startTransition(async () => {
      setBatches(await listImportBatches());
    });
  };

  useEffect(refresh, []);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Imports xlsx</h1>
        <p className="text-muted-foreground">
          Drag &amp; drop un fichier .xlsx investisseurs. L'import est idempotent (sha256 du
          fichier).
        </p>
      </div>

      <ImportDropzone onFinished={refresh} />

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Historique</h2>
        {batches.length === 0 && (
          <p className="text-sm text-muted-foreground">Aucun import pour l'instant.</p>
        )}
        {batches.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="pb-2">Fichier</th>
                <th className="pb-2 text-right">Lignes</th>
                <th className="pb-2 text-right">Insérées</th>
                <th className="pb-2 text-right">Mises à jour</th>
                <th className="pb-2 text-right">Skipped</th>
                <th className="pb-2 text-right">Date</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id} className="border-t">
                  <td className="py-2">{b.filename}</td>
                  <td className="py-2 text-right">{b.row_count?.toLocaleString() ?? '—'}</td>
                  <td className="py-2 text-right text-emerald-600">
                    {b.inserted_count.toLocaleString()}
                  </td>
                  <td className="py-2 text-right text-amber-600">
                    {b.updated_count.toLocaleString()}
                  </td>
                  <td className="py-2 text-right text-muted-foreground">
                    {b.skipped_count.toLocaleString()}
                  </td>
                  <td className="py-2 text-right text-xs text-muted-foreground">
                    {new Date(b.created_at).toLocaleString('fr-FR')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
