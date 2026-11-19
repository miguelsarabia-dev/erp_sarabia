CREATE TABLE public.employee (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE(company_id,id)
);
CREATE UNIQUE INDEX employee_name_unique ON public.employee(company_id,lower(btrim(name)));
CREATE INDEX employee_company_id_active_name_idx ON public.employee(company_id,active,name);
CREATE TABLE public.labor_payment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  expense_id uuid NOT NULL UNIQUE,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  idempotency_key uuid NOT NULL,
  cancelled_at timestamptz(3),
  cancellation_reason text NOT NULL DEFAULT '',
  created_by uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE(company_id,id),
  UNIQUE(company_id,idempotency_key),
  UNIQUE(company_id,expense_id),
  FOREIGN KEY(company_id,employee_id) REFERENCES public.employee(company_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(company_id,expense_id) REFERENCES public.expense(company_id,id) ON DELETE RESTRICT,
  CHECK (cancelled_at IS NULL OR length(btrim(cancellation_reason)) BETWEEN 1 AND 200)
);
CREATE INDEX labor_payment_company_id_employee_id_period_start_idx ON public.labor_payment(company_id,employee_id,period_start);
CREATE TABLE public.labor_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  worked_on date NOT NULL,
  product text NOT NULL CHECK (product IN ('Nuez garapiñada','Nuez con chocolate')),
  quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 9000000000000),
  rate_cents bigint NOT NULL CHECK (rate_cents BETWEEN 1 AND 9000000000000),
  total_cents bigint NOT NULL CHECK (total_cents BETWEEN 1 AND 9000000000000 AND total_cents = floor((quantity_milli::numeric * rate_cents + 500) / 1000)),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  active boolean NOT NULL DEFAULT true,
  payment_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE(company_id,id),
  FOREIGN KEY(company_id,employee_id) REFERENCES public.employee(company_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(company_id,payment_id) REFERENCES public.labor_payment(company_id,id) ON DELETE RESTRICT
);
CREATE INDEX labor_entry_company_id_employee_id_worked_on_idx ON public.labor_entry(company_id,employee_id,worked_on);
CREATE INDEX labor_entry_company_id_payment_id_idx ON public.labor_entry(company_id,payment_id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['employee','labor_entry','labor_payment'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO erp_runtime',t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY[''OWNER'',''ADMIN'',''SALES'',''FINANCE'',''VIEWER'']))',t);
    EXECUTE format('CREATE POLICY labor_insert ON public.%I FOR INSERT TO erp_runtime WITH CHECK (created_by=erp_private.actor_id() AND erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY[''OWNER'',''ADMIN'',''SALES'',''FINANCE'']))',t);
    EXECUTE format('CREATE POLICY labor_update ON public.%I FOR UPDATE TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY[''OWNER'',''ADMIN'',''SALES'',''FINANCE''])) WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY[''OWNER'',''ADMIN'',''SALES'',''FINANCE'']))',t);
    EXECUTE format('CREATE TRIGGER freeze_identity BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION erp_private.freeze_identity()',t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['labor_entry','labor_payment'] LOOP
    EXECUTE format('CREATE POLICY own_records ON public.%I AS RESTRICTIVE FOR SELECT TO erp_runtime USING (created_by=erp_private.actor_id() OR erp_private.has_role(company_id,ARRAY[''OWNER'']))',t);
    EXECUTE format('CREATE POLICY own_update ON public.%I AS RESTRICTIVE FOR UPDATE TO erp_runtime USING (created_by=erp_private.actor_id() OR erp_private.has_role(company_id,ARRAY[''OWNER''])) WITH CHECK (created_by=erp_private.actor_id() OR erp_private.has_role(company_id,ARRAY[''OWNER'']))',t);
  END LOOP;
END $$;

CREATE FUNCTION erp_private.guard_labor_entry() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN RAISE EXCEPTION 'Labor employee is immutable'; END IF;
    IF OLD.payment_id IS NOT NULL AND (
      (to_jsonb(NEW)-'payment_id') IS DISTINCT FROM (to_jsonb(OLD)-'payment_id') OR
      NEW.payment_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.labor_payment p WHERE p.id=OLD.payment_id AND p.cancelled_at IS NOT NULL)
    ) THEN RAISE EXCEPTION 'Paid labor is immutable; cancel payment first'; END IF;
  END IF;
  IF NEW.payment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.labor_payment p WHERE p.id=NEW.payment_id AND p.company_id=NEW.company_id
      AND p.employee_id=NEW.employee_id AND p.cancelled_at IS NULL AND NEW.active
      AND NEW.worked_on BETWEEN p.period_start AND p.period_end
  ) THEN RAISE EXCEPTION 'Invalid labor payment'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_labor_entry BEFORE INSERT OR UPDATE ON public.labor_entry FOR EACH ROW EXECUTE FUNCTION erp_private.guard_labor_entry();
CREATE FUNCTION erp_private.guard_labor_payment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL OR
    (to_jsonb(NEW)-'cancelled_at'-'cancellation_reason') IS DISTINCT FROM (to_jsonb(OLD)-'cancelled_at'-'cancellation_reason')
  THEN RAISE EXCEPTION 'Labor payment is immutable; only cancellation allowed'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_labor_payment BEFORE UPDATE ON public.labor_payment FOR EACH ROW EXECUTE FUNCTION erp_private.guard_labor_payment();
CREATE FUNCTION erp_private.guard_labor_expense() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p public.labor_payment;
BEGIN
  SELECT * INTO p FROM public.labor_payment WHERE expense_id=OLD.id;
  IF FOUND AND (p.cancelled_at IS NULL OR NEW.active OR NOT OLD.active OR
    (to_jsonb(NEW)-'active') IS DISTINCT FROM (to_jsonb(OLD)-'active'))
  THEN RAISE EXCEPTION 'Labor expense is managed through its payment'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_labor_expense BEFORE UPDATE ON public.expense FOR EACH ROW EXECUTE FUNCTION erp_private.guard_labor_expense();

-- Check the whole payment at commit, after both the expense and its work rows exist.
CREATE FUNCTION erp_private.check_labor_payment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids uuid[]; payment_id uuid; p public.labor_payment; e public.expense; total numeric; count_rows bigint;
BEGIN
  IF TG_TABLE_NAME='labor_entry' THEN
    ids := ARRAY[NEW.payment_id];
    IF TG_OP='UPDATE' THEN ids := array_append(ids,OLD.payment_id); END IF;
  ELSIF TG_TABLE_NAME='expense' THEN
    ids := ARRAY(SELECT id FROM public.labor_payment WHERE expense_id=NEW.id);
  ELSE ids := ARRAY[NEW.id]; END IF;
  FOREACH payment_id IN ARRAY ids LOOP
    IF payment_id IS NULL THEN CONTINUE; END IF;
    SELECT * INTO p FROM public.labor_payment WHERE id=payment_id;
    SELECT * INTO e FROM public.expense WHERE id=p.expense_id;
    SELECT coalesce(sum(total_cents),0),count(*) INTO total,count_rows FROM public.labor_entry WHERE labor_entry.payment_id=p.id;
    IF p.cancelled_at IS NULL THEN
      IF NOT e.active OR e.category <> 'Mano de obra' OR count_rows=0 OR e.amount_cents<>total THEN RAISE EXCEPTION 'Labor payment total differs from expense'; END IF;
    ELSE
      IF e.active OR count_rows<>0 THEN RAISE EXCEPTION 'Cancelled labor payment must release work and deactivate expense'; END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER check_labor_payment AFTER INSERT OR UPDATE ON public.labor_payment DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp_private.check_labor_payment();
CREATE CONSTRAINT TRIGGER check_labor_payment AFTER INSERT OR UPDATE ON public.labor_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp_private.check_labor_payment();
CREATE CONSTRAINT TRIGGER check_labor_payment AFTER UPDATE ON public.expense DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp_private.check_labor_payment();
REVOKE ALL ON FUNCTION erp_private.guard_labor_entry(), erp_private.guard_labor_payment(), erp_private.guard_labor_expense(), erp_private.check_labor_payment() FROM PUBLIC;
