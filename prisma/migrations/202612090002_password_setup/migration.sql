CREATE TABLE erp_private.password_setup (
  user_id uuid PRIMARY KEY,
  changed_at timestamptz
);
REVOKE ALL ON erp_private.password_setup FROM PUBLIC, erp_runtime;

CREATE FUNCTION erp_private.password_setup_state() RETURNS TABLE (pending boolean, changed_epoch bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT changed_at IS NULL, floor(extract(epoch FROM changed_at))::bigint
  FROM erp_private.password_setup WHERE user_id = erp_private.actor_id()
$$;

CREATE FUNCTION erp_private.complete_password_setup() RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH completed AS (
    UPDATE erp_private.password_setup SET changed_at = clock_timestamp()
    WHERE user_id = erp_private.actor_id() AND changed_at IS NULL
    RETURNING user_id
  )
  SELECT EXISTS (SELECT 1 FROM completed)
$$;

REVOKE ALL ON FUNCTION erp_private.password_setup_state(), erp_private.complete_password_setup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.password_setup_state(), erp_private.complete_password_setup() TO erp_runtime;
