-- Aucun droit admin/bureau tant que le mot de passe temporaire n'a pas été changé
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
  AND NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = _user_id AND raw_app_meta_data->>'must_change_password' = 'true'
  )
$$;

CREATE OR REPLACE FUNCTION public.is_staff(_user_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('admin','bureau'))
  AND NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = _user_id AND raw_app_meta_data->>'must_change_password' = 'true'
  )
$$;
