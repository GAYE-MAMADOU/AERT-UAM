import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const changeTemporaryPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ password: z.string().min(8).max(72) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: current, error } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    if (error || !current.user?.email) return { error: "Compte introuvable." };
    if (current.user.app_metadata?.must_change_password !== true) {
      return { error: "Aucun changement de mot de passe n'est requis." };
    }

    // Si la connexion réussit avec le « nouveau » mot de passe, c'est l'ancien.
    const probe = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data: same } = await probe.auth.signInWithPassword({
      email: current.user.email,
      password: data.password,
    });
    if (same.session) {
      return { error: "Choisis un mot de passe différent de celui donné par l'administrateur." };
    }

    const { error: updError } = await supabaseAdmin.auth.admin.updateUserById(context.userId, {
      password: data.password,
      app_metadata: { must_change_password: false },
    });
    return { error: updError?.message ?? null };
  });
