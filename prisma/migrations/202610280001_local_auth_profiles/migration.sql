-- Local test identities do not exist in Supabase Auth. Membership and operator
-- foreign keys still reference profile; only the provider-specific link is removed.
ALTER TABLE public.profile DROP CONSTRAINT IF EXISTS profile_auth_user_fk;
