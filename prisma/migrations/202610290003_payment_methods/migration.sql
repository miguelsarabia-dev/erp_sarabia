CREATE TABLE public.payment_method (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (company_id, id)
);
CREATE UNIQUE INDEX payment_method_company_name ON public.payment_method (company_id, lower(trim(name)));
ALTER TABLE public.payment_method ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_method FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.payment_method TO erp_runtime;
CREATE POLICY tenant_read ON public.payment_method FOR SELECT TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']));
CREATE POLICY finance_insert ON public.payment_method FOR INSERT TO erp_runtime WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','FINANCE']));
CREATE POLICY finance_update ON public.payment_method FOR UPDATE TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','FINANCE'])) WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','FINANCE']));
CREATE TRIGGER freeze_identity BEFORE UPDATE ON public.payment_method FOR EACH ROW EXECUTE FUNCTION erp_private.freeze_identity();
INSERT INTO public.payment_method(company_id, name)
SELECT c.id, m.name FROM public.company c CROSS JOIN (VALUES ('Efectivo'), ('Transferencia'), ('Tarjeta')) AS m(name);
CREATE FUNCTION erp_private.seed_payment_methods() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.payment_method(company_id, name) VALUES (NEW.id, 'Efectivo'), (NEW.id, 'Transferencia'), (NEW.id, 'Tarjeta');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.seed_payment_methods() FROM PUBLIC;
CREATE TRIGGER seed_payment_methods AFTER INSERT ON public.company FOR EACH ROW EXECUTE FUNCTION erp_private.seed_payment_methods();
