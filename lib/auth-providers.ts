import "server-only";
import type { User } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabaseOrigin } from "@/lib/env";

/**
 * Whether "Continue with Google" should be offered. Reads the Supabase project's public
 * auth settings, so the button appears as soon as the Google provider is enabled in the
 * Supabase dashboard — no redeploy or env change needed. Set
 * NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true to force it on, or =false to force it off.
 */
export async function isGoogleAuthEnabled(): Promise<boolean> {
  const override = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED;
  if (override === "true") return true;
  if (override === "false") return false;
  if (!isSupabaseConfigured()) return false;

  try {
    const response = await fetch(`${supabaseOrigin()}/auth/v1/settings`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "" },
      next: { revalidate: 300 },
    });
    if (!response.ok) return false;
    const settings = (await response.json()) as { external?: Record<string, boolean> };
    return settings.external?.google === true;
  } catch {
    // Unreachable Auth service: hide the button rather than offering a sign-in that can't work.
    return false;
  }
}

const EMAIL_LIKE_PROVIDERS = new Set(["email", "phone"]);

/**
 * Whether the account's address is already verified by whoever created it. Google checks the
 * address before Supabase ever sees it, so a provider account must never be asked to click a
 * Supabase confirmation link. Supabase stamps email_confirmed_at during the OAuth code
 * exchange too; this covers accounts where that didn't happen (an older account created while
 * "Confirm email" was on, or a Google address Google itself hasn't verified).
 */
export function isVerifiedByProvider(
  user: Pick<User, "email_confirmed_at" | "app_metadata" | "identities">,
): boolean {
  if (user.email_confirmed_at) return true;
  const provider = user.app_metadata?.provider;
  if (typeof provider === "string" && !EMAIL_LIKE_PROVIDERS.has(provider)) return true;
  return (user.identities ?? []).some((identity) => !EMAIL_LIKE_PROVIDERS.has(identity.provider));
}

/**
 * Records the provider's verification in Supabase, so the account is confirmed without a
 * Supabase confirmation email. Best effort: without a usable SUPABASE_SECRET_KEY it quietly
 * does nothing, because the session already works either way.
 */
export async function confirmProviderVerifiedUser(
  user: Pick<User, "id" | "email_confirmed_at" | "app_metadata" | "identities">,
): Promise<void> {
  if (user.email_confirmed_at || !isVerifiedByProvider(user)) return;
  const { confirmUserEmail } = await import("@/lib/supabase/server");
  // Leave the record as it is rather than failing a sign-in that already succeeded.
  await confirmUserEmail(user.id);
}
