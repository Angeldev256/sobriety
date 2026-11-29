import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { safeNextPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

/**
 * Lands here from Google sign-in, email confirmation and password-reset links.
 * Swaps the one-time code for a session cookie.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  // Google and Supabase send an error instead of a code when sign-in fails or is cancelled.
  const oauthError = searchParams.get("error_code") ?? searchParams.get("error");
  if (oauthError) {
    const cancelled = /access_denied|user_cancelled/i.test(oauthError);
    return NextResponse.redirect(`${origin}/login?error=${cancelled ? "denied" : "google"}`);
  }

  if (!code || !isSupabaseConfigured()) {
    return NextResponse.redirect(`${origin}/login?error=auth`);
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (next === "/reset-password") return NextResponse.redirect(`${origin}/reset-password`);
      return NextResponse.redirect(`${origin}/auth/welcome?next=${encodeURIComponent(next)}`);
    }
  } catch {
    // A dropped connection is handled the same way as a link that didn't work.
  }

  // Most common cause: the link was opened in a different browser, or it expired.
  return NextResponse.redirect(`${origin}/login?error=link`);
}
