-- Un numéro de transaction ne peut servir qu'à une seule inscription.
-- La comparaison ignore majuscules, espaces et ponctuation.
-- Une inscription refusée libère son numéro (faute de frappe, mauvaise capture...).
CREATE UNIQUE INDEX IF NOT EXISTS inscriptions_transaction_unique
ON public.inscriptions (upper(regexp_replace(reference_transaction, '[^A-Za-z0-9]', '', 'g')))
WHERE statut <> 'refuse' AND reference_transaction IS NOT NULL;
