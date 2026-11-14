CREATE TYPE public."AccountType" AS ENUM ('CASH','DEBIT','CREDIT');
CREATE TABLE public.financial_account (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
 name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200), type public."AccountType" NOT NULL,
 holder_id uuid REFERENCES public.profile(id) ON DELETE RESTRICT,
 company_id uuid REFERENCES public.company(id) ON DELETE RESTRICT,
 active boolean NOT NULL DEFAULT true, created_at timestamptz(3) NOT NULL DEFAULT now(),
 CHECK ((type='CASH' AND company_id IS NOT NULL) OR (type IN ('DEBIT','CREDIT') AND company_id IS NULL AND holder_id IS NOT NULL))
);
CREATE INDEX financial_account_holder_id_idx ON public.financial_account(holder_id);
CREATE INDEX financial_account_company_id_idx ON public.financial_account(company_id);
ALTER TABLE public.payment ADD COLUMN account_id uuid REFERENCES public.financial_account(id) ON DELETE RESTRICT;
ALTER TABLE public.expense ADD COLUMN account_id uuid REFERENCES public.financial_account(id) ON DELETE RESTRICT;
CREATE INDEX payment_account_idx ON public.payment(company_id,account_id);
CREATE INDEX expense_account_idx ON public.expense(company_id,account_id);
CREATE TABLE public.credit_card_payment (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE RESTRICT,
 source_account_id uuid NOT NULL REFERENCES public.financial_account(id) ON DELETE RESTRICT,
 credit_account_id uuid NOT NULL REFERENCES public.financial_account(id) ON DELETE RESTRICT,
 amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 9000000000000),
 paid_at timestamptz(3) NOT NULL, reference text NOT NULL DEFAULT '',
 active boolean NOT NULL DEFAULT true, cancellation_reason text NOT NULL DEFAULT '',
 created_by uuid NOT NULL, created_at timestamptz(3) NOT NULL DEFAULT now(), idempotency_key text NOT NULL,
 UNIQUE(company_id,idempotency_key), CHECK (source_account_id<>credit_account_id), CHECK (active OR length(trim(cancellation_reason))>0)
);
CREATE INDEX credit_card_payment_company_id_paid_at_idx ON public.credit_card_payment(company_id,paid_at);
ALTER TABLE public.financial_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_account FORCE ROW LEVEL SECURITY;
ALTER TABLE public.credit_card_payment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_card_payment FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON public.financial_account,public.credit_card_payment TO erp_runtime;
-- Narrow private lookup: current actor and current company context are always checked.
CREATE FUNCTION erp_private.account_available(target uuid, scope uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erp_private.in_scope(scope) AND erp_private.has_role(scope,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']) AND EXISTS (
 SELECT 1 FROM public.financial_account a WHERE a.id=target AND (
 (a.company_id=scope AND (a.holder_id IS NULL OR a.holder_id=erp_private.actor_id() OR erp_private.has_role(scope,ARRAY['OWNER']))) OR
 (a.company_id IS NULL AND EXISTS (SELECT 1 FROM public.membership m WHERE m.company_id=scope AND m.user_id=a.holder_id AND m.role='OWNER' AND m.active))
 ))
$$;
REVOKE ALL ON FUNCTION erp_private.account_available(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.account_available(uuid,uuid) TO erp_runtime;
CREATE POLICY account_read ON public.financial_account FOR SELECT TO erp_runtime USING (
 erp_private.has_role(nullif(current_setting('app.company_id',true),'')::uuid,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']) AND (
 (erp_private.in_scope(company_id) AND (holder_id IS NULL OR holder_id=erp_private.actor_id() OR erp_private.has_role(company_id,ARRAY['OWNER']))) OR
 (company_id IS NULL AND EXISTS (SELECT 1 FROM public.membership m WHERE erp_private.in_scope(m.company_id) AND m.user_id=holder_id AND m.role='OWNER' AND m.active))
 ));
CREATE POLICY account_insert ON public.financial_account FOR INSERT TO erp_runtime WITH CHECK (
 erp_private.has_role(nullif(current_setting('app.company_id',true),'')::uuid,ARRAY['OWNER']) AND
 ((company_id IS NULL AND holder_id=erp_private.actor_id()) OR (erp_private.in_scope(company_id) AND (holder_id IS NULL OR EXISTS (SELECT 1 FROM public.membership m WHERE m.company_id=financial_account.company_id AND m.user_id=holder_id AND m.active))))
);
CREATE POLICY account_update ON public.financial_account FOR UPDATE TO erp_runtime USING (
 erp_private.has_role(nullif(current_setting('app.company_id',true),'')::uuid,ARRAY['OWNER']) AND (holder_id=erp_private.actor_id() OR erp_private.in_scope(company_id))
) WITH CHECK (erp_private.has_role(nullif(current_setting('app.company_id',true),'')::uuid,ARRAY['OWNER']) AND (holder_id=erp_private.actor_id() OR erp_private.in_scope(company_id)));
CREATE FUNCTION erp_private.guard_account_identity() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 IF (to_jsonb(NEW)-ARRAY['name','active']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['name','active']) THEN RAISE EXCEPTION 'Account identity is immutable'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER guard_account_identity BEFORE UPDATE ON public.financial_account FOR EACH ROW EXECUTE FUNCTION erp_private.guard_account_identity();
-- Cash boxes are scoped to the company; each member also has a personal box.
CREATE FUNCTION erp_private.seed_cash_accounts() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 INSERT INTO public.financial_account(code,name,type,company_id) VALUES('cash-company:'||NEW.company_id,'Efectivo de empresa','CASH',NEW.company_id) ON CONFLICT(code) DO NOTHING;
 INSERT INTO public.financial_account(code,name,type,company_id,holder_id)
 SELECT 'cash-user:'||NEW.company_id||':'||NEW.user_id,'Efectivo · '||coalesce(nullif(p.name,''),p.email),'CASH',NEW.company_id,NEW.user_id FROM public.profile p WHERE p.id=NEW.user_id ON CONFLICT(code) DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER seed_cash_accounts AFTER INSERT ON public.membership FOR EACH ROW EXECUTE FUNCTION erp_private.seed_cash_accounts();
INSERT INTO public.financial_account(code,name,type,company_id) SELECT 'cash-company:'||id,'Efectivo de empresa','CASH',id FROM public.company;
INSERT INTO public.financial_account(code,name,type,company_id,holder_id)
 SELECT 'cash-user:'||m.company_id||':'||m.user_id,'Efectivo · '||coalesce(nullif(p.name,''),p.email),'CASH',m.company_id,m.user_id FROM public.membership m JOIN public.profile p ON p.id=m.user_id;
-- Only the owner sees all financial records. Other members see their own.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['payment','expense'] LOOP
 EXECUTE format('CREATE POLICY own_records ON public.%I AS RESTRICTIVE FOR SELECT TO erp_runtime USING (created_by=erp_private.actor_id() OR erp_private.has_role(company_id,ARRAY[''OWNER'']))',t);
 END LOOP;
END $$;
CREATE POLICY own_audits ON public.audit_event AS RESTRICTIVE FOR SELECT TO erp_runtime USING (actor_id=erp_private.actor_id() OR erp_private.has_role(company_id,ARRAY['OWNER']));
CREATE POLICY own_expense_update ON public.expense AS RESTRICTIVE FOR UPDATE TO erp_runtime USING (created_by=erp_private.actor_id() OR erp_private.has_role(company_id,ARRAY['OWNER'])) WITH CHECK (created_by=erp_private.actor_id() OR erp_private.has_role(company_id,ARRAY['OWNER']));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['payment','expense','payment_reversal'] LOOP
 EXECUTE format('DROP POLICY finance_insert ON public.%I',t);
 EXECUTE format('CREATE POLICY finance_insert ON public.%I FOR INSERT TO erp_runtime WITH CHECK (created_by=erp_private.actor_id() AND erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY[''OWNER'',''ADMIN'',''SALES'',''FINANCE'']))',t);
 END LOOP;
END $$;
DROP POLICY expense_update ON public.expense;
CREATE POLICY expense_update ON public.expense FOR UPDATE TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE'])) WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE']));
CREATE POLICY card_payment_read ON public.credit_card_payment FOR SELECT TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER']));
CREATE POLICY card_payment_insert ON public.credit_card_payment FOR INSERT TO erp_runtime WITH CHECK (created_by=erp_private.actor_id() AND erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER']));
CREATE POLICY card_payment_update ON public.credit_card_payment FOR UPDATE TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER'])) WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER']));
-- Aggregate order balances remain visible without revealing another user's transactions.
CREATE FUNCTION erp_private.order_paid(target uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(p.amount_cents),0)::bigint FROM public.payment p JOIN public.sales_order o ON o.id=p.order_id
 WHERE o.id=target AND erp_private.in_scope(o.company_id) AND erp_private.has_role(o.company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER'])
 AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id)
$$;
REVOKE ALL ON FUNCTION erp_private.order_paid(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.order_paid(uuid) TO erp_runtime;
CREATE FUNCTION erp_private.guard_movement_account() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a public.financial_account; BEGIN
 -- Legacy expenses may be corrected without guessing their historical account.
 IF TG_OP='UPDATE' AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id AND NEW.account_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.account_id IS NULL OR NOT erp_private.account_available(NEW.account_id,NEW.company_id) THEN RAISE EXCEPTION 'Account unavailable'; END IF;
 SELECT * INTO a FROM public.financial_account WHERE id=NEW.account_id;
 IF NOT a.active AND (TG_OP='INSERT' OR NEW.account_id IS DISTINCT FROM OLD.account_id) THEN RAISE EXCEPTION 'Account inactive'; END IF;
 IF TG_TABLE_NAME='payment' AND a.type='CREDIT' THEN RAISE EXCEPTION 'Cannot receive sales into credit card'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_movement_account BEFORE INSERT ON public.payment FOR EACH ROW EXECUTE FUNCTION erp_private.guard_movement_account();
CREATE TRIGGER guard_movement_account BEFORE INSERT OR UPDATE ON public.expense FOR EACH ROW EXECUTE FUNCTION erp_private.guard_movement_account();
CREATE FUNCTION erp_private.guard_card_payment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE source public.financial_account; card public.financial_account; BEGIN
 IF TG_OP='UPDATE' THEN
 IF NOT OLD.active OR NEW.active OR (to_jsonb(NEW)-ARRAY['active','cancellation_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['active','cancellation_reason']) THEN RAISE EXCEPTION 'Card payments can only be cancelled'; END IF;
 RETURN NEW;
 END IF;
 IF NOT NEW.active THEN RAISE EXCEPTION 'Card payments start active'; END IF;
 IF NOT erp_private.account_available(NEW.source_account_id,NEW.company_id) OR NOT erp_private.account_available(NEW.credit_account_id,NEW.company_id) THEN RAISE EXCEPTION 'Account unavailable'; END IF;
 SELECT * INTO source FROM public.financial_account WHERE id=NEW.source_account_id;
 SELECT * INTO card FROM public.financial_account WHERE id=NEW.credit_account_id;
 IF source.type='CREDIT' OR card.type<>'CREDIT' OR NOT source.active OR NOT card.active THEN RAISE EXCEPTION 'Invalid card payment accounts'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_card_payment BEFORE INSERT OR UPDATE ON public.credit_card_payment FOR EACH ROW EXECUTE FUNCTION erp_private.guard_card_payment();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA erp_private FROM PUBLIC;

CREATE POLICY own_records ON public.payment_reversal AS RESTRICTIVE FOR SELECT TO erp_runtime USING (EXISTS (SELECT 1 FROM public.payment p WHERE p.id=payment_id));
CREATE OR REPLACE FUNCTION erp_private.guard_reversal() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 PERFORM o.id FROM public.sales_order o JOIN public.payment p ON p.order_id=o.id WHERE p.id=NEW.payment_id AND p.company_id=NEW.company_id FOR UPDATE OF o;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment unavailable'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION erp_private.guard_order() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE subtotal bigint; BEGIN
 IF TG_OP='UPDATE' THEN
   IF OLD.status='CANCELLED' OR (OLD.status='CONFIRMED' AND (NEW.status NOT IN ('CONFIRMED','CANCELLED') OR
     (to_jsonb(NEW)-ARRAY['status','cancelled_at','version','delivery_status','delivery_method','delivery_address','delivery_date']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','cancelled_at','version','delivery_status','delivery_method','delivery_address','delivery_date']))) THEN
     RAISE EXCEPTION 'Confirmed order is immutable';
   END IF;
   IF NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id THEN RAISE EXCEPTION 'Immutable identity'; END IF;
   IF NEW.status='CONFIRMED' AND OLD.status='DRAFT' THEN
     SELECT sum(total_cents) INTO subtotal FROM public.order_item WHERE order_id=OLD.id;
     IF subtotal IS NULL OR subtotal<>NEW.subtotal_cents THEN RAISE EXCEPTION 'Invalid order subtotal'; END IF;
   END IF;
   IF NEW.status='CANCELLED' AND erp_private.order_paid(OLD.id)>0 THEN
     RAISE EXCEPTION 'Reverse payments before cancellation';
   END IF;
 ELSIF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'Orders start as drafts'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION erp_private.guard_payment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE o public.sales_order; BEGIN
 SELECT * INTO o FROM public.sales_order WHERE id=NEW.order_id AND company_id=NEW.company_id FOR UPDATE;
 IF o.status IS DISTINCT FROM 'CONFIRMED'::public."OrderStatus" THEN RAISE EXCEPTION 'Payment requires confirmed order'; END IF;
 IF erp_private.order_paid(o.id)+NEW.amount_cents>o.total_cents THEN RAISE EXCEPTION 'Payment exceeds balance'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION erp_private.order_paid_at(target uuid, cutoff timestamptz) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(p.amount_cents),0)::bigint FROM public.payment p JOIN public.sales_order o ON o.id=p.order_id
 WHERE o.id=target AND erp_private.in_scope(o.company_id) AND erp_private.has_role(o.company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']) AND p.paid_at<cutoff
 AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id)
$$;
REVOKE ALL ON FUNCTION erp_private.order_paid_at(uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.order_paid_at(uuid,timestamptz) TO erp_runtime;
