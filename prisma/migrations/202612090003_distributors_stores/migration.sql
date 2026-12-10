CREATE TABLE public.distributor (
  company_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  commission_basis_points integer NOT NULL DEFAULT 0 CHECK (commission_basis_points BETWEEN 0 AND 10000),
  PRIMARY KEY (company_id, membership_id),
  FOREIGN KEY (company_id, membership_id) REFERENCES public.membership(company_id, id)
);

CREATE TABLE public.retail_store (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  distributor_id uuid NOT NULL,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  address text NOT NULL DEFAULT '',
  default_mode text NOT NULL CHECK (default_mode IN ('CONSIGNMENT', 'DIRECT')),
  created_by uuid NOT NULL REFERENCES public.profile(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  FOREIGN KEY (company_id, customer_id) REFERENCES public.customer(company_id, id),
  FOREIGN KEY (company_id, distributor_id) REFERENCES public.distributor(company_id, membership_id)
);
CREATE INDEX retail_store_assignment_idx ON public.retail_store(company_id, distributor_id);
CREATE INDEX retail_store_customer_idx ON public.retail_store(company_id, customer_id);

ALTER TABLE public.distributor ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.distributor FORCE ROW LEVEL SECURITY;
ALTER TABLE public.retail_store ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retail_store FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.distributor, public.retail_store FROM PUBLIC;
GRANT SELECT, INSERT ON public.distributor, public.retail_store TO erp_runtime;
GRANT UPDATE (commission_basis_points) ON public.distributor TO erp_runtime;
GRANT UPDATE (distributor_id) ON public.retail_store TO erp_runtime;

CREATE POLICY distributor_read ON public.distributor FOR SELECT TO erp_runtime USING (
  erp_private.in_scope(company_id) AND (
    erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']) OR EXISTS (
      SELECT 1 FROM public.membership m WHERE m.id = distributor.membership_id
        AND m.company_id = distributor.company_id AND m.active
        AND m.user_id = erp_private.actor_id()
    )
  )
);
CREATE POLICY distributor_manage ON public.distributor FOR ALL TO erp_runtime
USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']))
WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']));

CREATE POLICY retail_store_read ON public.retail_store FOR SELECT TO erp_runtime USING (
  erp_private.in_scope(company_id) AND EXISTS (
    SELECT 1 FROM public.distributor d
    WHERE d.company_id = retail_store.company_id AND d.membership_id = distributor_id
  )
);
CREATE POLICY retail_store_manage ON public.retail_store FOR ALL TO erp_runtime
USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']))
WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']));

-- Limit the exception to the commercial customer of an assigned store.
DROP POLICY scoped_sales_customer ON public.customer;
CREATE POLICY scoped_sales_customer_read ON public.customer AS RESTRICTIVE
FOR SELECT TO erp_runtime USING (
  NOT erp_private.is_scoped_sales(company_id) OR created_by = erp_private.actor_id() OR EXISTS (
    SELECT 1 FROM public.retail_store s WHERE s.company_id = customer.company_id AND s.customer_id = customer.id
  )
);
CREATE POLICY scoped_sales_customer_update ON public.customer AS RESTRICTIVE
FOR UPDATE TO erp_runtime
USING (NOT erp_private.is_scoped_sales(company_id) OR created_by = erp_private.actor_id())
WITH CHECK (NOT erp_private.is_scoped_sales(company_id) OR created_by = erp_private.actor_id());
