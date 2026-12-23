-- Références plus difficiles à deviner et sans collisions (ex. CRV-26-3FA9C1)
ALTER TABLE public.inscriptions ALTER COLUMN reference
  SET DEFAULT ('CRV-' || to_char(now(),'YY') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6)));

-- Limites de saisie appliquées par la base (NOT VALID : n'affecte pas les anciennes lignes à la migration)
ALTER TABLE public.inscriptions ADD CONSTRAINT inscriptions_longueurs CHECK (
  length(nom_complet) <= 120 AND length(telephone) <= 30 AND length(coalesce(email,'')) <= 254
  AND length(coalesce(filiere,'')) <= 120 AND length(coalesce(reference_transaction,'')) <= 80
  AND bagages BETWEEN 1 AND 20) NOT VALID;
ALTER TABLE public.caravanes ADD CONSTRAINT caravanes_lien_https
  CHECK (lien_paiement IS NULL OR lien_paiement ~ '^https://') NOT VALID;

CREATE OR REPLACE FUNCTION public.tel_normalise(t text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(regexp_replace(t, '\D', '', 'g'), '^(00)?221(?=\d{9}$)', '')
$$;

-- Une seule inscription active par téléphone et par caravane
CREATE UNIQUE INDEX IF NOT EXISTS inscriptions_telephone_unique
  ON public.inscriptions (caravane_id, public.tel_normalise(telephone)) WHERE statut <> 'refuse';
CREATE INDEX IF NOT EXISTS inscriptions_caravane_statut_idx ON public.inscriptions (caravane_id, statut);

CREATE OR REPLACE FUNCTION public.places_restantes(_caravane uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT greatest(0,
    coalesce((SELECT sum(places_total) FROM public.bus WHERE caravane_id = _caravane), 0)
    - (SELECT count(*) FROM public.inscriptions WHERE caravane_id = _caravane AND statut <> 'refuse'))::int
$$;
GRANT EXECUTE ON FUNCTION public.places_restantes(uuid) TO anon, authenticated;

-- Inscription atomique : la caravane est verrouillée, deux personnes ne peuvent pas prendre la même place
CREATE OR REPLACE FUNCTION public.create_inscription(
  _id uuid, _caravane uuid, _nom text, _telephone text, _email text, _filiere text,
  _bagages int, _transaction text, _preuve text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.caravanes; existante uuid;
BEGIN
  SELECT * INTO c FROM public.caravanes WHERE id = _caravane FOR UPDATE;
  IF NOT FOUND OR c.status <> 'ouverte' OR c.lien_paiement IS NULL THEN RAISE EXCEPTION 'FERMEE'; END IF;

  -- Renvoi du même formulaire (réseau coupé) : on rend le billet déjà créé
  SELECT id INTO existante FROM public.inscriptions
   WHERE caravane_id = _caravane AND statut <> 'refuse'
     AND public.tel_normalise(telephone) = public.tel_normalise(_telephone)
     AND upper(regexp_replace(reference_transaction,'[^A-Za-z0-9]','','g')) = _transaction;
  IF FOUND THEN RETURN existante; END IF;

  IF public.places_restantes(_caravane) <= 0 THEN RAISE EXCEPTION 'COMPLET'; END IF;

  INSERT INTO public.inscriptions (id, caravane_id, nom_complet, telephone, email, filiere, bagages,
    montant, moyen_paiement, reference_transaction, statut, preuve_path)
  VALUES (_id, _caravane, _nom, _telephone, nullif(_email,''), nullif(_filiere,''), _bagages,
    c.prix, 'manuel', _transaction, 'en_attente', _preuve);
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.create_inscription(uuid,uuid,text,text,text,text,int,text,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_inscription(uuid,uuid,text,text,text,text,int,text,text) TO service_role;

-- Validation atomique : deux admins en même temps ne peuvent pas surcharger un car
CREATE OR REPLACE FUNCTION public.validate_inscription(_id uuid, _transaction text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.inscriptions; b public.bus; occupees int;
BEGIN
  IF NOT coalesce(public.is_staff(auth.uid()), false) THEN RAISE EXCEPTION 'Accès refusé'; END IF;
  SELECT * INTO i FROM public.inscriptions WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inscription introuvable'; END IF;
  PERFORM 1 FROM public.caravanes WHERE id = i.caravane_id FOR UPDATE;
  SELECT * INTO i FROM public.inscriptions WHERE id = _id FOR UPDATE;
  IF i.statut <> 'en_attente' THEN RAISE EXCEPTION 'Inscription déjà traitée'; END IF;

  FOR b IN SELECT * FROM public.bus WHERE caravane_id = i.caravane_id AND status = 'ouvert' ORDER BY numero LOOP
    SELECT count(*) INTO occupees FROM public.inscriptions WHERE bus_id = b.id AND statut = 'valide';
    IF occupees < b.places_total THEN
      UPDATE public.inscriptions SET statut = 'valide', reference_transaction = _transaction,
        bus_id = b.id, valide_par = auth.uid(), valide_le = now() WHERE id = _id;
      IF occupees + 1 >= b.places_total THEN UPDATE public.bus SET status = 'plein' WHERE id = b.id; END IF;
      RETURN coalesce(b.nom, 'Bus ' || b.numero);
    END IF;
  END LOOP;
  RAISE EXCEPTION 'Aucun bus ouvert disponible. Ouvre un nouveau bus.';
END $$;
REVOKE ALL ON FUNCTION public.validate_inscription(uuid,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.validate_inscription(uuid,text) TO authenticated;

-- Fichiers : limites imposées par le stockage lui-même
UPDATE storage.buckets SET file_size_limit = 3145728, allowed_mime_types = ARRAY['image/jpeg','image/png']
 WHERE id = 'preuves-paiement';
UPDATE storage.buckets SET file_size_limit = 52428800, allowed_mime_types = ARRAY['image/jpeg','image/png','video/mp4']
 WHERE id = 'archives';

-- Nécessaire aux règles d’accès du bureau (retiré par une ancienne migration)
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated;
