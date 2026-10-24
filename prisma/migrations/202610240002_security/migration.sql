-- Migration owner must be a PostgreSQL administrator. Runtime never owns objects.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'erp_runtime') THEN
    CREATE ROLE erp_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END $$;
ALTER ROLE erp_runtime SET search_path = public, pg_temp;
CREATE SCHEMA IF NOT EXISTS erp_private;
REVOKE ALL ON SCHEMA erp_private FROM PUBLIC;
GRANT USAGE ON SCHEMA public, erp_private TO erp_runtime;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
  END IF;
END $$;
CREATE FUNCTION erp_private.actor_id() RETURNS uuid LANGUAGE sql STABLE
SET search_path = '' AS $$ SELECT nullif(current_setting('app.actor_id', true), '')::uuid $$;
CREATE FUNCTION erp_private.in_scope(target uuid) RETURNS boolean LANGUAGE sql STABLE
SET search_path = '' AS $$ SELECT target::text = nullif(current_setting('app.company_id', true), '') $$;
-- These narrow helpers read membership without recursively entering its policies.
-- Their owner is the migration administrator; no dynamic SQL or client actor argument.
CREATE FUNCTION erp_private.has_role(target uuid, allowed text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT EXISTS (SELECT 1 FROM public.membership m JOIN public.company c ON c.id=m.company_id
 WHERE m.company_id=target AND m.user_id=erp_private.actor_id() AND m.active AND c.active AND m.role::text=ANY(allowed))
$$;
CREATE FUNCTION erp_private.is_operator() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT EXISTS (SELECT 1 FROM public.platform_operator WHERE user_id=erp_private.actor_id())
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA erp_private FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA erp_private TO erp_runtime;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['profile','platform_operator','company','membership','invitation','customer','product','sales_order','order_item','payment','payment_reversal','expense','audit_event'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
   EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
 END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON profile TO erp_runtime;
GRANT SELECT ON platform_operator TO erp_runtime;
GRANT SELECT, INSERT, UPDATE ON company, membership, invitation, customer, product, sales_order, expense TO erp_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON order_item TO erp_runtime;
GRANT SELECT, INSERT ON payment, payment_reversal, audit_event TO erp_runtime;
CREATE POLICY profile_read ON profile FOR SELECT TO erp_runtime USING (
 id=erp_private.actor_id() OR EXISTS (SELECT 1 FROM membership m WHERE m.user_id=profile.id AND erp_private.in_scope(m.company_id) AND erp_private.has_role(m.company_id, ARRAY['OWNER','ADMIN']))
);
CREATE POLICY profile_insert ON profile FOR INSERT TO erp_runtime WITH CHECK (id=erp_private.actor_id());
CREATE POLICY profile_update ON profile FOR UPDATE TO erp_runtime USING (id=erp_private.actor_id()) WITH CHECK (id=erp_private.actor_id());
CREATE POLICY operator_read ON platform_operator FOR SELECT TO erp_runtime USING (user_id=erp_private.actor_id());
CREATE POLICY company_read ON company FOR SELECT TO erp_runtime USING (erp_private.is_operator() OR erp_private.has_role(id, ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']));
CREATE POLICY company_insert ON company FOR INSERT TO erp_runtime WITH CHECK (erp_private.is_operator());
CREATE POLICY company_update ON company FOR UPDATE TO erp_runtime USING (erp_private.in_scope(id) AND erp_private.has_role(id, ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER'])) WITH CHECK (erp_private.in_scope(id) AND erp_private.has_role(id, ARRAY['OWNER']));
CREATE POLICY membership_read ON membership FOR SELECT TO erp_runtime USING (user_id=erp_private.actor_id() OR (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN'])));
CREATE POLICY membership_insert ON membership FOR INSERT TO erp_runtime WITH CHECK (erp_private.in_scope(company_id) AND role<>'OWNER' AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']));
CREATE POLICY membership_update ON membership FOR UPDATE TO erp_runtime USING (erp_private.in_scope(company_id) AND role<>'OWNER' AND user_id<>erp_private.actor_id() AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN'])) WITH CHECK (erp_private.in_scope(company_id) AND role<>'OWNER' AND user_id<>erp_private.actor_id() AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']));
CREATE POLICY invitation_read ON invitation FOR SELECT TO erp_runtime USING (erp_private.is_operator() OR (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN'])));
CREATE POLICY invitation_insert ON invitation FOR INSERT TO erp_runtime WITH CHECK (created_by=erp_private.actor_id() AND ((erp_private.is_operator() AND role='OWNER') OR (erp_private.in_scope(company_id) AND role<>'OWNER' AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN']))));
CREATE POLICY invitation_update ON invitation FOR UPDATE TO erp_runtime USING (erp_private.is_operator()) WITH CHECK (erp_private.is_operator());
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['customer','product','sales_order','order_item','payment','payment_reversal','expense','audit_event'] LOOP
   EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY[''OWNER'',''ADMIN'',''SALES'',''FINANCE'',''VIEWER'']))', t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['customer','product','sales_order','order_item'] LOOP
   EXECUTE format('CREATE POLICY sales_insert ON public.%I FOR INSERT TO erp_runtime WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY[''OWNER'',''ADMIN'',''SALES'']))', t);
   -- Broad USING allows finance to acquire a row lock; WITH CHECK still forbids its updates.
   EXECUTE format('CREATE POLICY sales_update ON public.%I FOR UPDATE TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY[''OWNER'',''ADMIN'',''SALES'',''FINANCE'',''VIEWER''])) WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY[''OWNER'',''ADMIN'',''SALES'']))', t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['payment','payment_reversal','expense'] LOOP
   EXECUTE format('CREATE POLICY finance_insert ON public.%I FOR INSERT TO erp_runtime WITH CHECK (created_by=erp_private.actor_id() AND erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY[''OWNER'',''ADMIN'',''FINANCE'']))', t);
 END LOOP;
END $$;
CREATE POLICY draft_item_delete ON order_item FOR DELETE TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','SALES']));
CREATE POLICY expense_update ON expense FOR UPDATE TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','FINANCE'])) WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','FINANCE']));
CREATE POLICY audit_insert ON audit_event FOR INSERT TO erp_runtime WITH CHECK (actor_id=erp_private.actor_id() AND erp_private.in_scope(company_id) AND (erp_private.is_operator() OR erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','SALES','FINANCE'])));
ALTER TABLE company ADD CONSTRAINT mxn_only CHECK (currency='MXN');
ALTER TABLE product ADD CONSTRAINT product_price_valid CHECK (price_cents BETWEEN 0 AND 9000000000000);
ALTER TABLE order_item ADD CONSTRAINT item_values_valid CHECK (price_cents BETWEEN 0 AND 9000000000000 AND quantity_milli BETWEEN 1 AND 9000000000000 AND total_cents = floor((price_cents::numeric * quantity_milli + 500) / 1000) AND total_cents<=9000000000000);
ALTER TABLE sales_order ADD CONSTRAINT order_values_valid CHECK (discount_cents>=0 AND discount_cents<=subtotal_cents AND shipping_cents>=0 AND subtotal_cents>=0 AND total_cents=subtotal_cents-discount_cents+shipping_cents AND total_cents<=9000000000000);
ALTER TABLE payment ADD CONSTRAINT payment_positive CHECK (amount_cents BETWEEN 1 AND 9000000000000);
ALTER TABLE expense ADD CONSTRAINT expense_positive CHECK (amount_cents BETWEEN 1 AND 9000000000000);
ALTER TABLE payment_reversal ADD CONSTRAINT reversal_reason CHECK (length(trim(reason))>0);
CREATE FUNCTION erp_private.guard_item() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE s public."OrderStatus"; fractional boolean; BEGIN
 SELECT status INTO s FROM public.sales_order WHERE id=coalesce(NEW.order_id, OLD.order_id) FOR UPDATE;
 IF s IS DISTINCT FROM 'DRAFT'::public."OrderStatus" THEN RAISE EXCEPTION 'Only draft lines can change'; END IF;
 IF TG_OP<>'DELETE' THEN
   SELECT allows_fractional INTO fractional FROM public.product WHERE id=NEW.product_id;
   IF NOT fractional AND NEW.quantity_milli % 1000 <> 0 THEN RAISE EXCEPTION 'Whole quantities required'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER guard_item BEFORE INSERT OR UPDATE OR DELETE ON order_item FOR EACH ROW EXECUTE FUNCTION erp_private.guard_item();
CREATE FUNCTION erp_private.guard_order() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE subtotal bigint; BEGIN
 IF TG_OP='UPDATE' THEN
   IF OLD.status='CANCELLED' OR (OLD.status='CONFIRMED' AND (NEW.status NOT IN ('CONFIRMED','CANCELLED') OR
     (to_jsonb(NEW)-ARRAY['status','cancelled_at','version']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','cancelled_at','version']))) THEN
     RAISE EXCEPTION 'Confirmed order is immutable';
   END IF;
   IF NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id THEN RAISE EXCEPTION 'Immutable identity'; END IF;
   IF NEW.status='CONFIRMED' AND OLD.status='DRAFT' THEN
     SELECT sum(total_cents) INTO subtotal FROM public.order_item WHERE order_id=OLD.id;
     IF subtotal IS NULL OR subtotal<>NEW.subtotal_cents THEN RAISE EXCEPTION 'Invalid order subtotal'; END IF;
   END IF;
   IF NEW.status='CANCELLED' AND EXISTS (SELECT 1 FROM public.payment p WHERE p.order_id=OLD.id AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id)) THEN
     RAISE EXCEPTION 'Reverse payments before cancellation';
   END IF;
 ELSIF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'Orders start as drafts'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_order BEFORE INSERT OR UPDATE ON sales_order FOR EACH ROW EXECUTE FUNCTION erp_private.guard_order();
CREATE FUNCTION erp_private.guard_payment() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE o public.sales_order; paid bigint; BEGIN
 SELECT * INTO o FROM public.sales_order WHERE id=NEW.order_id AND company_id=NEW.company_id FOR UPDATE;
 IF o.status IS DISTINCT FROM 'CONFIRMED'::public."OrderStatus" THEN RAISE EXCEPTION 'Payment requires confirmed order'; END IF;
 SELECT coalesce(sum(p.amount_cents),0) INTO paid FROM public.payment p WHERE p.order_id=o.id AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id);
 IF paid+NEW.amount_cents>o.total_cents THEN RAISE EXCEPTION 'Payment exceeds balance'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_payment BEFORE INSERT ON payment FOR EACH ROW EXECUTE FUNCTION erp_private.guard_payment();
CREATE FUNCTION erp_private.guard_reversal() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 PERFORM o.id FROM public.sales_order o JOIN public.payment p ON p.order_id=o.id WHERE p.id=NEW.payment_id FOR UPDATE OF o;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_reversal BEFORE INSERT ON payment_reversal FOR EACH ROW EXECUTE FUNCTION erp_private.guard_reversal();
CREATE FUNCTION public.accept_invitation(token text) RETURNS TABLE(slug text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE invite public.invitation; actor uuid; address text; BEGIN
 actor := erp_private.actor_id();
 SELECT lower(email) INTO address FROM public.profile WHERE id=actor;
 SELECT * INTO invite FROM public.invitation WHERE token_hash=token FOR UPDATE;
 IF actor IS NULL OR invite.id IS NULL OR invite.accepted_at IS NOT NULL OR invite.expires_at<=now() OR lower(invite.email) IS DISTINCT FROM address THEN
   RAISE EXCEPTION 'Invitation unavailable';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.company WHERE id=invite.company_id AND active) THEN RAISE EXCEPTION 'Company unavailable'; END IF;
 -- An invitation cannot silently change an existing role or reactivate a revoked membership.
 IF EXISTS (SELECT 1 FROM public.membership WHERE company_id=invite.company_id AND user_id=actor) THEN RAISE EXCEPTION 'Membership already exists'; END IF;
 INSERT INTO public.membership(id, company_id, user_id, role, active) VALUES (gen_random_uuid(), invite.company_id, actor, invite.role, true);
 UPDATE public.invitation SET accepted_at=now() WHERE id=invite.id;
 INSERT INTO public.audit_event(id, company_id, actor_id, action, entity_id, details) VALUES(gen_random_uuid(),invite.company_id,actor,'invitation.accepted',invite.id::text,'{}');
 RETURN QUERY SELECT c.slug FROM public.company c WHERE c.id=invite.company_id;
END $$;
REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text) TO erp_runtime;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA erp_private FROM PUBLIC;
-- Ensure future migrations do not accidentally expose tables through Supabase's API.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
DO $$ BEGIN
 IF to_regclass('auth.users') IS NOT NULL THEN
   ALTER TABLE public.profile ADD CONSTRAINT profile_auth_user_fk FOREIGN KEY(id) REFERENCES auth.users(id) ON DELETE RESTRICT;
 END IF;
END $$;
CREATE POLICY platform_audit_read ON audit_event FOR SELECT TO erp_runtime USING (erp_private.in_scope(company_id) AND erp_private.is_operator());
CREATE FUNCTION erp_private.freeze_identity() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE key text; BEGIN
 FOREACH key IN ARRAY ARRAY['id','company_id','user_id','created_by','created_at'] LOOP
   IF (to_jsonb(NEW)->key) IS DISTINCT FROM (to_jsonb(OLD)->key) THEN RAISE EXCEPTION 'Immutable identity: %',key; END IF;
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.freeze_identity() FROM PUBLIC;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['customer','product','sales_order','order_item','expense','membership','invitation'] LOOP
   EXECUTE format('CREATE TRIGGER freeze_identity BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION erp_private.freeze_identity()',t);
 END LOOP;
END $$;
CREATE POLICY order_actor_check ON sales_order AS RESTRICTIVE FOR INSERT TO erp_runtime WITH CHECK (created_by=erp_private.actor_id());
CREATE POLICY invitation_manager_update ON invitation FOR UPDATE TO erp_runtime
 USING (erp_private.in_scope(company_id) AND role<>'OWNER' AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN']))
 WITH CHECK (erp_private.in_scope(company_id) AND role<>'OWNER' AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN']));
CREATE FUNCTION public.preview_invitation(token text) RETURNS TABLE(company_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT c.name FROM public.invitation i
 JOIN public.company c ON c.id=i.company_id
 JOIN public.profile p ON p.id=erp_private.actor_id() AND lower(p.email)=lower(i.email)
 WHERE i.token_hash=token AND i.accepted_at IS NULL AND i.expires_at>now() AND c.active
 AND NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.company_id=i.company_id AND m.user_id=p.id)
$$;
REVOKE ALL ON FUNCTION public.preview_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_invitation(text) TO erp_runtime;
