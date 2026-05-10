import Link from 'next/link';

export default function DataPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Data</h1>
        <p className="text-muted-foreground">Imports xlsx et maintenance des embeddings.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/admin/data/imports"
          className="rounded-lg border p-6 transition hover:bg-muted/30"
        >
          <h2 className="font-semibold">Imports xlsx</h2>
          <p className="text-sm text-muted-foreground">
            Importer une nouvelle base d'investisseurs et voir l'historique des imports.
          </p>
        </Link>
      </div>
    </div>
  );
}
