CREATE TABLE public.inventory_lot (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  product_id uuid NOT NULL,
  code text NOT NULL CHECK (length(trim(code)) BETWEEN 1 AND 200),
  expires_on date NOT NULL,
  UNIQUE (company_id, id),
  UNIQUE (company_id, product_id, code),
  FOREIGN KEY (company_id, product_id) REFERENCES public.product(company_id, id)
);

CREATE TABLE public.inventory_receipt (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 9000000000000),
  origin text NOT NULL CHECK (origin IN ('PURCHASE', 'PRODUCTION', 'COMMERCIAL_RETURN')),
  received_on date NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profile(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, lot_id) REFERENCES public.inventory_lot(company_id, id)
);
CREATE INDEX inventory_receipt_lot_idx ON public.inventory_receipt(company_id, lot_id);

DO $$
DECLARE relation text;
DECLARE api_role text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['inventory_lot','inventory_receipt'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', relation);
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON public.%I FROM %I', relation, api_role);
      END IF;
    END LOOP;
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO erp_runtime', relation);
    EXECUTE format(
      'CREATE POLICY warehouse_access ON public.%I TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY[''OWNER'',''ADMIN''])) WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY[''OWNER'',''ADMIN'']))',
      relation
    );
  END LOOP;
END $$;

CREATE POLICY inventory_receipt_actor ON public.inventory_receipt AS RESTRICTIVE
FOR INSERT TO erp_runtime WITH CHECK (created_by = erp_private.actor_id());

CREATE POLICY inventory_receipt_origin ON public.inventory_receipt AS RESTRICTIVE
FOR INSERT TO erp_runtime WITH CHECK (origin <> 'COMMERCIAL_RETURN');
