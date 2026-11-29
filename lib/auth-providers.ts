import "server-only";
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
