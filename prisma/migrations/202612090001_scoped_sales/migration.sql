-- Opt in per membership so existing sales users keep their current access.
CREATE TABLE erp_private.scoped_sales_membership (
  company_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  PRIMARY KEY (company_id, membership_id),
  FOREIGN KEY (company_id, membership_id)
    REFERENCES public.membership(company_id, id) ON DELETE CASCADE
);
REVOKE ALL ON erp_private.scoped_sales_membership FROM PUBLIC, erp_runtime;

CREATE FUNCTION erp_private.is_scoped_sales(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1
    FROM erp_private.scoped_sales_membership s
    JOIN public.membership m ON m.company_id = s.company_id AND m.id = s.membership_id
    WHERE s.company_id = target AND m.user_id = erp_private.actor_id()
      AND m.active AND m.role = 'SALES'
  )
$$;
REVOKE ALL ON FUNCTION erp_private.is_scoped_sales(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.is_scoped_sales(uuid) TO erp_runtime;

CREATE POLICY scoped_sales_customer ON public.customer AS RESTRICTIVE
FOR ALL TO erp_runtime
USING (NOT erp_private.is_scoped_sales(company_id) OR created_by = erp_private.actor_id())
WITH CHECK (NOT erp_private.is_scoped_sales(company_id) OR created_by = erp_private.actor_id());

CREATE POLICY scoped_sales_order ON public.sales_order AS RESTRICTIVE
FOR ALL TO erp_runtime
USING (NOT erp_private.is_scoped_sales(company_id) OR created_by = erp_private.actor_id())
WITH CHECK (
  NOT erp_private.is_scoped_sales(company_id) OR (
    created_by = erp_private.actor_id() AND EXISTS (
      SELECT 1 FROM public.customer c
      WHERE c.id = customer_id AND c.company_id = sales_order.company_id
        AND c.created_by = erp_private.actor_id()
    )
  )
);

CREATE POLICY scoped_sales_order_item ON public.order_item AS RESTRICTIVE
FOR ALL TO erp_runtime USING (
  NOT erp_private.is_scoped_sales(company_id) OR EXISTS (
    SELECT 1 FROM public.sales_order o
    WHERE o.id = order_id AND o.company_id = order_item.company_id
      AND o.created_by = erp_private.actor_id()
  )
);

CREATE POLICY scoped_sales_payment ON public.payment AS RESTRICTIVE
FOR ALL TO erp_runtime USING (
  NOT erp_private.is_scoped_sales(company_id) OR EXISTS (
    SELECT 1 FROM public.sales_order o
    WHERE o.id = order_id AND o.company_id = payment.company_id
      AND o.created_by = erp_private.actor_id()
  )
);

CREATE OR REPLACE FUNCTION erp_private.order_paid(target uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(p.amount_cents),0)::bigint FROM public.payment p JOIN public.sales_order o ON o.id=p.order_id
 WHERE o.id=target AND erp_private.in_scope(o.company_id) AND erp_private.has_role(o.company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER'])
 AND (NOT erp_private.is_scoped_sales(o.company_id) OR o.created_by=erp_private.actor_id())
 AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id)
$$;

CREATE OR REPLACE FUNCTION erp_private.order_paid_at(target uuid, cutoff timestamptz) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(p.amount_cents),0)::bigint FROM public.payment p JOIN public.sales_order o ON o.id=p.order_id
 WHERE o.id=target AND erp_private.in_scope(o.company_id) AND erp_private.has_role(o.company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']) AND p.paid_at<cutoff
 AND (NOT erp_private.is_scoped_sales(o.company_id) OR o.created_by=erp_private.actor_id())
 AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id)
$$;

CREATE POLICY scoped_sales_catalog_insert ON public.product AS RESTRICTIVE
FOR INSERT TO erp_runtime WITH CHECK (NOT erp_private.is_scoped_sales(company_id));

CREATE POLICY scoped_sales_catalog_update ON public.product AS RESTRICTIVE
FOR UPDATE TO erp_runtime WITH CHECK (NOT erp_private.is_scoped_sales(company_id));

CREATE POLICY scoped_sales_expense ON public.expense AS RESTRICTIVE
FOR ALL TO erp_runtime USING (NOT erp_private.is_scoped_sales(company_id));

CREATE POLICY scoped_sales_audit_read ON public.audit_event AS RESTRICTIVE
FOR SELECT TO erp_runtime USING (
  NOT erp_private.is_scoped_sales(company_id) OR actor_id = erp_private.actor_id()
);
