import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { changeTemporaryPassword } from "@/lib/password.functions";

export const Route = createFileRoute("/changer-mot-de-passe")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Nouveau mot de passe · AERT–UAM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    if (data.user.app_metadata?.must_change_password !== true) throw redirect({ to: "/admin" });
    return { email: data.user.email! };
  },
  component: ChangePasswordPage,
});

function ChangePasswordPage() {
  const { email } = Route.useRouteContext();
  const navigate = useNavigate();
  const change = useServerFn(changeTemporaryPassword);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmation) {
      toast.error("Les deux mots de passe ne correspondent pas.");
      return;
    }
    setLoading(true);
    try {
      const res = await change({ data: { password } });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      // Nouvelle session, à jour avec le nouveau mot de passe
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      toast.success("Mot de passe modifié");
      if (error) await supabase.auth.signOut();
      navigate({ to: error ? "/auth" : "/admin" });
    } catch {
      toast.error("Impossible de modifier le mot de passe. Reconnecte-toi et réessaie.");
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/auth" });
  }

  return (
    <div className="container-prose py-16 max-w-md">
      <h1 className="font-display text-3xl text-primary mb-2">Choisis ton mot de passe</h1>
      <p className="text-sm text-muted-foreground mb-8">
        C'est ta première connexion ({email}). Remplace le mot de passe temporaire pour continuer.
      </p>
      <form onSubmit={submit} className="space-y-4 bg-card p-6 rounded-xl border border-border">
        <div>
          <Label htmlFor="password">Nouveau mot de passe (8 caractères minimum)</Label>
          <Input
            id="password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="confirmation">Confirme le mot de passe</Label>
          <Input
            id="confirmation"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            required
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Afficher les mots de passe
        </label>
        <Button type="submit" disabled={loading} className="w-full">
          {loading ? "..." : "Enregistrer"}
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={signOut}>
          Se déconnecter
        </Button>
      </form>
    </div>
  );
}
