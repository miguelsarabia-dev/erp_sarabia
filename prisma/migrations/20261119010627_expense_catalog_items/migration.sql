-- Expand the existing header; historical and internally generated labor expenses remain valid.
BEGIN;
ALTER TABLE public.expense ADD COLUMN itemized boolean NOT NULL DEFAULT false;
CREATE TABLE public.expense_concept (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  category text NOT NULL CHECK (category IN ('Materia prima','Empaque','Transporte y logística','Servicios','Renta','Nómina','Mano de obra','Equipo y mantenimiento','Publicidad','Impuestos y comisiones','Otros')),
  unit text NOT NULL CHECK (unit IN ('pieza','paquete','caja','bolsa','kg','g','l','ml')),
  created_by uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE(company_id,id)
);
CREATE UNIQUE INDEX expense_concept_name_unique ON public.expense_concept(company_id,lower(btrim(name)));
CREATE INDEX expense_concept_company_id_name_idx ON public.expense_concept(company_id,name);
CREATE TABLE public.expense_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  expense_id uuid NOT NULL,
  concept_id uuid NOT NULL,
  position integer NOT NULL CHECK (position BETWEEN 0 AND 99),
  concept_name text NOT NULL CHECK (length(btrim(concept_name)) BETWEEN 1 AND 200),
  category text NOT NULL,
  unit text NOT NULL CHECK (unit IN ('pieza','paquete','caja','bolsa','kg','g','l','ml')),
  quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 9000000000000),
  price_cents bigint NOT NULL CHECK (price_cents BETWEEN 1 AND 9000000000000),
  total_cents bigint NOT NULL CHECK (total_cents BETWEEN 1 AND 9000000000000 AND total_cents=floor((price_cents::numeric*quantity_milli+500)/1000)),
  CHECK (unit IN ('kg','g','l','ml') OR quantity_milli%1000=0),
  UNIQUE(expense_id,position),
  FOREIGN KEY(company_id,expense_id) REFERENCES public.expense(company_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(company_id,concept_id) REFERENCES public.expense_concept(company_id,id) ON DELETE RESTRICT
);
CREATE INDEX expense_item_company_id_expense_id_idx ON public.expense_item(company_id,expense_id);
CREATE INDEX expense_item_company_id_concept_id_idx ON public.expense_item(company_id,concept_id);

ALTER TABLE public.expense_concept ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_concept FORCE ROW LEVEL SECURITY;
ALTER TABLE public.expense_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_item FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.expense_concept,public.expense_item FROM PUBLIC;
GRANT SELECT,INSERT ON public.expense_concept TO erp_runtime;
GRANT SELECT,INSERT,DELETE ON public.expense_item TO erp_runtime;
CREATE POLICY tenant_read ON public.expense_concept FOR SELECT TO erp_runtime
  USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']));
CREATE POLICY concept_insert ON public.expense_concept FOR INSERT TO erp_runtime
  WITH CHECK (created_by=erp_private.actor_id() AND erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE']));
CREATE POLICY item_read ON public.expense_item FOR SELECT TO erp_runtime
  USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.expense e WHERE e.company_id=expense_item.company_id AND e.id=expense_item.expense_id));
CREATE POLICY item_insert ON public.expense_item FOR INSERT TO erp_runtime
  WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE'])
    AND EXISTS (SELECT 1 FROM public.expense e WHERE e.company_id=expense_item.company_id AND e.id=expense_item.expense_id AND (e.created_by=erp_private.actor_id() OR erp_private.has_role(e.company_id,ARRAY['OWNER']))));
CREATE POLICY item_delete ON public.expense_item FOR DELETE TO erp_runtime
  USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE'])
    AND EXISTS (SELECT 1 FROM public.expense e WHERE e.company_id=expense_item.company_id AND e.id=expense_item.expense_id AND (e.created_by=erp_private.actor_id() OR erp_private.has_role(e.company_id,ARRAY['OWNER']))));

-- Lock the header before changing its details, including direct runtime SQL.
CREATE FUNCTION erp_private.guard_expense_item() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE parent public.expense; catalog public.expense_concept; header_id uuid; scope uuid;
BEGIN
  IF TG_OP='DELETE' THEN header_id:=OLD.expense_id; scope:=OLD.company_id;
  ELSE header_id:=NEW.expense_id; scope:=NEW.company_id; END IF;
  SELECT * INTO parent FROM public.expense WHERE id=header_id AND company_id=scope FOR UPDATE;
  IF NOT FOUND OR NOT parent.itemized OR EXISTS(SELECT 1 FROM public.labor_payment WHERE expense_id=header_id)
    THEN RAISE EXCEPTION 'Expense does not accept items'; END IF;
  IF TG_OP='INSERT' THEN
    SELECT * INTO catalog FROM public.expense_concept WHERE id=NEW.concept_id AND company_id=scope;
    IF NOT FOUND OR (NEW.concept_name,NEW.category,NEW.unit) IS DISTINCT FROM (catalog.name,catalog.category,catalog.unit)
      THEN RAISE EXCEPTION 'Expense concept snapshot differs from catalog'; END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER guard_expense_item BEFORE INSERT OR DELETE ON public.expense_item FOR EACH ROW EXECUTE FUNCTION erp_private.guard_expense_item();
CREATE FUNCTION erp_private.guard_expense_mode() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.itemized IS DISTINCT FROM OLD.itemized THEN RAISE EXCEPTION 'Expense detail mode is immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_expense_mode BEFORE UPDATE ON public.expense FOR EACH ROW EXECUTE FUNCTION erp_private.guard_expense_mode();

-- Check after the transaction has written both the header and all its items.
CREATE FUNCTION erp_private.check_expense_items() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE header_id uuid; parent public.expense; total numeric; count_rows bigint;
BEGIN
  IF TG_TABLE_NAME='expense' THEN header_id:=NEW.id;
  ELSIF TG_OP='DELETE' THEN header_id:=OLD.expense_id;
  ELSE header_id:=NEW.expense_id; END IF;
  SELECT * INTO parent FROM public.expense WHERE id=header_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(sum(total_cents),0),count(*) INTO total,count_rows FROM public.expense_item WHERE expense_id=header_id;
  IF parent.itemized THEN
    IF count_rows NOT BETWEEN 1 AND 100 OR parent.amount_cents<>total THEN RAISE EXCEPTION 'Expense total differs from items'; END IF;
  ELSIF count_rows<>0 THEN RAISE EXCEPTION 'Legacy expense cannot have items'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER check_expense_items AFTER INSERT OR UPDATE ON public.expense DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp_private.check_expense_items();
CREATE CONSTRAINT TRIGGER check_expense_items AFTER INSERT OR DELETE ON public.expense_item DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp_private.check_expense_items();
REVOKE ALL ON FUNCTION erp_private.guard_expense_item(),erp_private.guard_expense_mode(),erp_private.check_expense_items() FROM PUBLIC;
DO $$ DECLARE api_role text; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON public.expense_concept,public.expense_item FROM %I',api_role);
      EXECUTE format('REVOKE ALL ON FUNCTION erp_private.guard_expense_item(),erp_private.guard_expense_mode(),erp_private.check_expense_items() FROM %I',api_role);
    END IF;
  END LOOP;
END $$;

-- Only the requested company's catalog is initialized; no historical expenses are inferred.
INSERT INTO public.expense_concept(company_id,name,category,unit,created_by)
SELECT c.id,v.name,v.category,v.unit,m.user_id
FROM public.company c
JOIN LATERAL (SELECT user_id FROM public.membership WHERE company_id=c.id AND role='OWNER' ORDER BY id LIMIT 1) m ON true
CROSS JOIN (VALUES
  ('Nuez natural mitades','Materia prima','kg'),
  ('Nuez natural pedacería','Materia prima','kg'),
  ('Azúcar','Materia prima','kg'),
  ('Chocolate','Materia prima','kg'),
  ('Cajas blancas para envíos','Empaque','pieza')
) v(name,category,unit)
WHERE c.slug='nueces-delitte';

COMMIT;
