export function isAuthorizedEmail(
  email: string | null | undefined,
  whitelist: readonly string[],
): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return whitelist.some((allowed) => allowed.toLowerCase() === normalized);
}
