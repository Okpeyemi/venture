'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { isAuthorizedEmail } from '@/lib/auth/whitelist';
import { env } from '@/lib/env';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const SignInSchema = z.object({
  email: z.string().email(),
});

export type SignInState = { ok: boolean; message: string } | null;

export async function signInWithMagicLink(
  _prev: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const parsed = SignInSchema.safeParse({ email: formData.get('email') });
  if (!parsed.success) {
    return { ok: false, message: 'Adresse email invalide.' };
  }

  const { email } = parsed.data;
  if (!isAuthorizedEmail(email, env().ADMIN_EMAIL_WHITELIST)) {
    // Same generic message as success → no email enumeration.
    return { ok: true, message: 'Si cet email est autorisé, un lien de connexion a été envoyé.' };
  }

  const supabase = await createServerSupabaseClient();
  const headersList = await headers();
  const origin =
    headersList.get('origin') ?? `https://${headersList.get('host') ?? 'localhost:3000'}`;

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback` },
  });

  if (error) {
    return { ok: false, message: 'Impossible d’envoyer le lien. Réessaye dans un instant.' };
  }

  return { ok: true, message: 'Si cet email est autorisé, un lien de connexion a été envoyé.' };
}
