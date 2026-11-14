-- Existing customers can only be attributed when their creation was audited.
ALTER TABLE public.customer ADD COLUMN created_by uuid REFERENCES public.profile(id) ON DELETE RESTRICT;
ALTER TABLE public.customer DISABLE TRIGGER freeze_identity;
UPDATE public.customer c SET created_by = a.actor_id
FROM LATERAL (SELECT 1) unused,
 public.audit_event a
WHERE a.company_id = c.company_id AND a.entity_id = c.id::text AND a.action = 'customer.created'
 AND a.id = (SELECT a2.id FROM public.audit_event a2 WHERE a2.company_id = c.company_id AND a2.entity_id = c.id::text AND a2.action = 'customer.created' ORDER BY a2.created_at, a2.id LIMIT 1)
 AND EXISTS (SELECT 1 FROM public.profile p WHERE p.id = a.actor_id);
ALTER TABLE public.customer ENABLE TRIGGER freeze_identity;
CREATE INDEX customer_company_created_by_idx ON public.customer(company_id, created_by);
CREATE INDEX sales_order_company_created_by_idx ON public.sales_order(company_id, created_by);
CREATE INDEX expense_company_created_by_idx ON public.expense(company_id, created_by);
CREATE INDEX payment_company_created_by_idx ON public.payment(company_id, created_by);
CREATE POLICY customer_actor_check ON public.customer AS RESTRICTIVE FOR INSERT TO erp_runtime WITH CHECK (created_by = erp_private.actor_id());
-- Members can identify colleagues who created records in their company.
DROP POLICY membership_read ON public.membership;
CREATE POLICY membership_read ON public.membership FOR SELECT TO erp_runtime USING (user_id=erp_private.actor_id() OR (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER'])));
DROP POLICY profile_read ON public.profile;
CREATE POLICY profile_read ON public.profile FOR SELECT TO erp_runtime USING (id=erp_private.actor_id() OR EXISTS (SELECT 1 FROM public.membership m WHERE m.user_id=profile.id AND erp_private.in_scope(m.company_id) AND erp_private.has_role(m.company_id, ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER'])));
