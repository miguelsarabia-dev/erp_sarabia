-- Preserve confirmed order financial data while allowing delivery tracking.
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
   IF NEW.status='CANCELLED' AND EXISTS (SELECT 1 FROM public.payment p WHERE p.order_id=OLD.id AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id)) THEN
     RAISE EXCEPTION 'Reverse payments before cancellation';
   END IF;
 ELSIF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'Orders start as drafts'; END IF;
 RETURN NEW;
END $$;
