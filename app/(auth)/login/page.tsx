'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { type SignInState, signInWithMagicLink } from './actions';

export default function LoginPage() {
  const [state, formAction, pending] = useActionState<SignInState, FormData>(
    signInWithMagicLink,
    null,
  );

  return (
    <div className="space-y-6 rounded-lg border bg-card p-6 shadow-sm">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">venture-app</h1>
        <p className="text-sm text-muted-foreground">Connecte-toi avec ton email autorisé.</p>
      </header>

      <form action={formAction} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="toi@example.com"
          />
        </div>

        <Button type="submit" disabled={pending} className="w-full">
          {pending ? 'Envoi…' : 'Recevoir un lien magique'}
        </Button>
      </form>

      {state && (
        <p
          className={`text-sm ${state.ok ? 'text-emerald-600' : 'text-destructive'}`}
          aria-live="polite"
        >
          {state.message}
        </p>
      )}
    </div>
  );
}
