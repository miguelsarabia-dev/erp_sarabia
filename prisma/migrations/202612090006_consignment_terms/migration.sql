CREATE TABLE public.consignment_terms (
  company_id uuid NOT NULL,
  store_id uuid NOT NULL,
  product_id uuid NOT NULL,
  fixed_cents bigint,
  retail_cents bigint,
  store_basis_points integer,
  PRIMARY KEY (company_id, store_id, product_id),
  FOREIGN KEY (company_id, store_id) REFERENCES public.retail_store(company_id, id),
  FOREIGN KEY (company_id, product_id) REFERENCES public.product(company_id, id),
  CHECK ((
    (fixed_cents BETWEEN 1 AND 9000000000000 AND retail_cents IS NULL AND store_basis_points IS NULL)
    OR (fixed_cents IS NULL AND retail_cents BETWEEN 1 AND 9000000000000 AND store_basis_points BETWEEN 0 AND 9999)
  ) IS TRUE)
);
ALTER TABLE public.consignment_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consignment_terms FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.consignment_terms FROM PUBLIC;
DO $$ DECLARE api_role text; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON public.consignment_terms FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT ON public.consignment_terms TO erp_runtime;
GRANT UPDATE (fixed_cents, retail_cents, store_basis_points) ON public.consignment_terms TO erp_runtime;

CREATE POLICY consignment_terms_read ON public.consignment_terms FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (
  SELECT 1 FROM public.retail_store s WHERE s.company_id = consignment_terms.company_id AND s.id = store_id
));
CREATE POLICY consignment_terms_manage ON public.consignment_terms FOR ALL TO erp_runtime
USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']))
WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']));
