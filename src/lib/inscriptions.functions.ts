import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "preuves-paiement";
const MAX_SIZE = 3 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
};

const schema = z.object({
  caravane_id: z.string().uuid(),
  nom_complet: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[\p{L}\p{M}' ’.-]+$/u),
  telephone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ]{7,20}$/),
  email: z.union([z.literal(""), z.string().max(254).email()]),
  filiere: z
    .string()
    .trim()
    .max(120)
    .regex(/^[^<>]*$/),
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
      throw new Error("Joins une capture d'écran (JPG ou PNG, 3 Mo maximum).");
    }
    const fields = Object.fromEntries([...form.entries()].filter(([k]) => k !== "preuve"));
    return { ...schema.parse(fields), preuve };
  })
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { preuve, ...fields } = data;

    // Le type annoncé par le navigateur peut être falsifié : on lit la signature du fichier.
    const bytes = new Uint8Array(await preuve.arrayBuffer());
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b);
    if (!(preuve.type === "image/jpeg" ? isJpg : isPng)) {
      return { id: null, error: "Ce fichier n'est pas une image JPG ou PNG valide." };
    }

    const newId = crypto.randomUUID();
    const path = `${fields.caravane_id}/${newId}.${TYPES[preuve.type]}`;
    const upload = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, bytes, { contentType: preuve.type });
    if (upload.error) {
      console.error("Upload preuve", upload.error.message);
      return { id: null, error: "Impossible d'envoyer la capture. Réessaie." };
    }

    const { data: id, error } = await supabaseAdmin.rpc("create_inscription", {
      _id: newId,
      _caravane: fields.caravane_id,
      _nom: fields.nom_complet,
      _telephone: fields.telephone,
      _email: fields.email,
      _filiere: fields.filiere,
      _bagages: fields.bagages,
      _transaction: fields.reference_transaction,
      _preuve: path,
    });
    if (!error && id === newId) return { id: newId, error: null };

    // Échec, ou billet déjà créé auparavant : la capture envoyée ne sert pas.
    await supabaseAdmin.storage.from(BUCKET).remove([path]);
    if (!error) return { id: id as string, error: null };

    const known: Record<string, string> = {
      inscriptions_transaction_unique: "Ce numéro de transaction a déjà été utilisé.",
      inscriptions_telephone_unique: "Ce numéro de téléphone a déjà une inscription sur cette caravane.",
      COMPLET: "La caravane est complète. Si tu as déjà payé, contacte le bureau.",
      FERMEE: "Les inscriptions à cette caravane sont fermées.",
    };
    const key = Object.keys(known).find((k) => error.message.includes(k));
    if (!key) console.error("Inscription", error.message);
    return { id: null, error: key ? known[key] : "Inscription impossible. Contacte le bureau." };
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
