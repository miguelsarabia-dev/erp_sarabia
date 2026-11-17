CREATE TYPE public."FundLocation" AS ENUM ('OWNER_BANK', 'OWNER_CASH', 'LAURA_BANK', 'LAURA_CASH');

ALTER TABLE public.payment ADD COLUMN fund_location public."FundLocation";
ALTER TABLE public.expense ADD COLUMN fund_location public."FundLocation";
ALTER TABLE public.company ADD COLUMN laura_membership_id uuid;
ALTER TABLE public.company ADD CONSTRAINT company_laura_membership_fkey
  FOREIGN KEY (laura_membership_id) REFERENCES public.membership (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION erp_private.guard_laura_membership() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.laura_membership_id IS NOT NULL AND (
    NEW.slug <> 'nueces-delitte' OR NOT EXISTS (
      SELECT 1 FROM public.membership m
      WHERE m.company_id = NEW.id AND m.id = NEW.laura_membership_id AND m.active AND m.role <> 'OWNER'
    )
  ) THEN
    RAISE EXCEPTION 'Invalid Laura membership';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_laura_membership BEFORE INSERT OR UPDATE OF laura_membership_id ON public.company
FOR EACH ROW EXECUTE FUNCTION erp_private.guard_laura_membership();

CREATE OR REPLACE FUNCTION erp_private.guard_movement_account() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  a public.financial_account;
BEGIN
  IF EXISTS (SELECT 1 FROM public.company c WHERE c.id = NEW.company_id AND c.slug = 'nueces-delitte') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.fund_location IS NULL OR NEW.account_id IS NOT NULL THEN
        RAISE EXCEPTION 'Fund location required';
      END IF;
    ELSIF NEW.account_id IS DISTINCT FROM OLD.account_id OR
      (OLD.fund_location IS NOT NULL AND NEW.fund_location IS NULL) THEN
      RAISE EXCEPTION 'Invalid fund location correction';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.fund_location IS NOT NULL THEN RAISE EXCEPTION 'Fund location unavailable'; END IF;

  IF TG_OP = 'UPDATE' AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id AND NEW.account_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.account_id IS NULL OR NOT erp_private.account_available(NEW.account_id, NEW.company_id) THEN RAISE EXCEPTION 'Account unavailable'; END IF;
  SELECT * INTO a FROM public.financial_account WHERE id = NEW.account_id;
  IF NOT a.active AND (TG_OP = 'INSERT' OR NEW.account_id IS DISTINCT FROM OLD.account_id) THEN RAISE EXCEPTION 'Account inactive'; END IF;
  IF TG_TABLE_NAME = 'payment' AND a.type = 'CREDIT' THEN RAISE EXCEPTION 'Cannot receive sales into credit card'; END IF;
  RETURN NEW;
END $$;

-- Project only the classifications of accounts on movements the caller can read.
-- Account visibility alone does not cover personal cash used by someone else.
CREATE FUNCTION erp_private.historical_fund_locations(scope uuid)
RETURNS TABLE(account_id uuid, location public."FundLocation")
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.id, (CASE
    WHEN m.role = 'OWNER' AND a.type = 'DEBIT' THEN 'OWNER_BANK'
    WHEN m.role = 'OWNER' AND a.type = 'CASH' THEN 'OWNER_CASH'
    WHEN a.type = 'DEBIT' THEN 'LAURA_BANK'
    WHEN a.type = 'CASH' THEN 'LAURA_CASH'
  END)::public."FundLocation"
  FROM public.company c
  JOIN public.membership m ON m.company_id = c.id AND (m.role = 'OWNER' OR m.id = c.laura_membership_id)
  JOIN public.financial_account a ON a.holder_id = m.user_id
  WHERE c.id = scope AND c.slug = 'nueces-delitte' AND erp_private.in_scope(scope)
    AND erp_private.has_role(scope, ARRAY['OWNER', 'ADMIN', 'SALES', 'FINANCE', 'VIEWER'])
    AND ((a.type = 'CASH' AND a.company_id = scope) OR (a.type = 'DEBIT' AND a.company_id IS NULL))
    AND (
      EXISTS (SELECT 1 FROM public.payment p WHERE p.company_id = scope AND p.account_id = a.id
        AND (p.created_by = erp_private.actor_id() OR erp_private.has_role(scope, ARRAY['OWNER'])))
      OR EXISTS (SELECT 1 FROM public.expense e WHERE e.company_id = scope AND e.account_id = a.id
        AND (e.created_by = erp_private.actor_id() OR erp_private.has_role(scope, ARRAY['OWNER'])))
    )
$$;
REVOKE ALL ON FUNCTION erp_private.guard_laura_membership() FROM PUBLIC;
REVOKE ALL ON FUNCTION erp_private.historical_fund_locations(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.historical_fund_locations(uuid) TO erp_runtime;
