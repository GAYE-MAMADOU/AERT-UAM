-- Validation manuelle des paiements (remplace PayTech)
ALTER TABLE public.caravanes ADD COLUMN IF NOT EXISTS lien_paiement TEXT;
ALTER TABLE public.inscriptions ADD COLUMN IF NOT EXISTS preuve_path TEXT;

-- Bucket PRIVÉ pour les captures : accès uniquement via le serveur (service_role)
INSERT INTO storage.buckets (id, name, public)
VALUES ('preuves-paiement', 'preuves-paiement', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Les inscriptions publiques passent désormais par le serveur. Sans ce retrait,
-- n'importe qui pourrait insérer directement une inscription déjà « valide ».
DROP POLICY IF EXISTS "Anyone can subscribe" ON public.inscriptions;

-- Le billet est visible dès l'envoi de la preuve (le QR ne s'affiche qu'après validation)
CREATE OR REPLACE FUNCTION public.get_ticket(_id uuid)
RETURNS TABLE (
  id uuid, reference text, nom_complet text, telephone text, statut text, montant integer,
  caravane_titre text, caravane_trajet text, caravane_date timestamptz, bus_nom text, bus_numero int
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT i.id, i.reference, i.nom_complet, i.telephone, i.statut::text, i.montant,
         c.titre, c.trajet, c.date_depart, b.nom, b.numero
  FROM public.inscriptions i
  JOIN public.caravanes c ON c.id = i.caravane_id
  LEFT JOIN public.bus b ON b.id = i.bus_id
  WHERE i.id = _id
  LIMIT 1
$$;
