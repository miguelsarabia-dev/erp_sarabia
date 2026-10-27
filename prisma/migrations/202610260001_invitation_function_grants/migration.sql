-- Supabase default privileges grant EXECUTE directly to API roles, separately
-- from PUBLIC. Keep these server-only functions inaccessible through the API.
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON FUNCTION public.preview_invitation(text) FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
