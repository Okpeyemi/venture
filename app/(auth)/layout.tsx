export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-muted/30 p-8">
      <div className="w-full max-w-sm">{children}</div>
    </main>
  );
}
