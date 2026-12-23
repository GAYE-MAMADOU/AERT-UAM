import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "preuves-paiement";
const MAX_SIZE = 4 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const schema = z.object({
  caravane_id: z.string().uuid(),
  nom_complet: z.string().trim().min(2).max(120),
  telephone: z.string().trim().min(7).max(30),
  email: z.union([z.literal(""), z.string().email()]),
  filiere: z.string().trim().max(120),
  bagages: z.coerce.number().int().min(1).max(20),
  reference_transaction: z
    .string()
    .max(80)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .pipe(z.string().min(6)),
});

export const submitInscription = createServerFn({ method: "POST" })
  .validator((form: unknown) => {
    if (!(form instanceof FormData)) throw new Error("Formulaire invalide");
    const preuve = form.get("preuve");
    if (!(preuve instanceof File) || !TYPES[preuve.type] || preuve.size > MAX_SIZE) {
      throw new Error("Joins une capture d'écran (JPG, PNG ou WebP, 4 Mo maximum).");
    }
    const fields = Object.fromEntries([...form.entries()].filter(([k]) => k !== "preuve"));
    return { ...schema.parse(fields), preuve };
  })
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { preuve, ...fields } = data;

    const { data: caravane } = await supabaseAdmin
      .from("caravanes")
      .select("prix, status, lien_paiement")
      .eq("id", fields.caravane_id)
      .maybeSingle();
    if (!caravane || caravane.status !== "ouverte" || !caravane.lien_paiement) {
      return { id: null, error: "Les inscriptions à cette caravane ne sont pas ouvertes." };
    }

    const id = crypto.randomUUID();
    const path = `${fields.caravane_id}/${id}.${TYPES[preuve.type]}`;
    const upload = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, await preuve.arrayBuffer(), { contentType: preuve.type });
    if (upload.error) {
      console.error("Upload preuve", upload.error.message);
      return { id: null, error: "Impossible d'envoyer la capture. Réessaie." };
    }

    // La référence est tirée au hasard par la base : on réessaie en cas de doublon.
    for (let attempt = 0; attempt < 3; attempt++) {
      const { error } = await supabaseAdmin.from("inscriptions").insert({
        ...fields,
        id,
        email: fields.email || null,
        filiere: fields.filiere || null,
        reference_transaction: fields.reference_transaction,
        montant: caravane.prix,
        moyen_paiement: "manuel",
        statut: "en_attente",
        preuve_path: path,
      });
      if (!error) return { id, error: null };
      if (error.message.includes("inscriptions_transaction_unique")) {
        await supabaseAdmin.storage.from(BUCKET).remove([path]);
        return {
          id: null,
          error: "Ce numéro de transaction a déjà été utilisé. Vérifie-le ou contacte le bureau.",
        };
      }
      if (error.code !== "23505") {
        console.error("Insertion inscription", error.message);
        break;
      }
    }
    await supabaseAdmin.storage.from(BUCKET).remove([path]);
    return { id: null, error: "Inscription impossible. Contacte le bureau." };
  });

// Lien temporaire vers la capture, réservé aux admins et au bureau.
export const getPreuveUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ inscription_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .in("role", ["admin", "bureau"]);
    const meta = context.claims.app_metadata as { must_change_password?: boolean } | undefined;
    if (!roles?.length || meta?.must_change_password) throw new Error("Forbidden");

    const { data: insc } = await supabaseAdmin
      .from("inscriptions")
      .select("preuve_path")
      .eq("id", data.inscription_id)
      .maybeSingle();
    if (!insc?.preuve_path) throw new Error("Aucune capture pour cette inscription.");

    const { data: signed, error } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUrl(insc.preuve_path, 300);
    if (error) throw new Error(error.message);
    return { url: signed.signedUrl };
  });
