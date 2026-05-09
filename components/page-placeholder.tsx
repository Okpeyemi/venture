type Props = {
  title: string;
  description: string;
};

export function PagePlaceholder({ title, description }: Props) {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-muted-foreground">{description}</p>
      <div className="mt-8 rounded-lg border border-dashed p-12 text-center text-sm text-muted-foreground">
        Bientôt disponible.
      </div>
    </div>
  );
}
