ALTER TABLE public.sales_order ADD COLUMN store_id uuid;
ALTER TABLE public.sales_order ADD FOREIGN KEY (company_id, store_id) REFERENCES public.retail_store(company_id, id);
CREATE INDEX sales_order_store_idx ON public.sales_order(company_id, store_id);

DROP POLICY scoped_sales_order ON public.sales_order;
CREATE POLICY scoped_sales_order ON public.sales_order AS RESTRICTIVE FOR ALL TO erp_runtime
USING (
  CASE WHEN store_id IS NOT NULL
    THEN EXISTS (SELECT 1 FROM public.retail_store s WHERE s.id = store_id AND s.company_id = sales_order.company_id)
    ELSE NOT erp_private.is_scoped_sales(company_id) OR created_by = erp_private.actor_id()
  END
)
WITH CHECK (
  store_id IS NULL AND (NOT erp_private.is_scoped_sales(company_id) OR (
    created_by = erp_private.actor_id() AND EXISTS (SELECT 1 FROM public.customer c
      WHERE c.id = customer_id AND c.company_id = sales_order.company_id AND c.created_by = erp_private.actor_id())
  ))
);

DROP POLICY scoped_sales_order_item ON public.order_item;
CREATE POLICY scoped_sales_order_item ON public.order_item AS RESTRICTIVE FOR ALL TO erp_runtime
USING (EXISTS (SELECT 1 FROM public.sales_order o WHERE o.id = order_id AND o.company_id = order_item.company_id));
DROP POLICY scoped_sales_payment ON public.payment;
CREATE POLICY scoped_sales_payment ON public.payment AS RESTRICTIVE FOR ALL TO erp_runtime
USING (EXISTS (SELECT 1 FROM public.sales_order o WHERE o.id = order_id AND o.company_id = payment.company_id));

CREATE TABLE public.consignment_sale (
  order_id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  store_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  distributor_id uuid NOT NULL,
  sold_on date NOT NULL,
  mode text NOT NULL CHECK (mode IN ('CONSIGNMENT','DIRECT')),
  quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 9000000000000),
  commission_basis_points integer NOT NULL CHECK (commission_basis_points BETWEEN 0 AND 10000),
  unit_cents bigint NOT NULL CHECK (unit_cents > 0),
  retail_cents bigint,
  store_basis_points integer,
  FOREIGN KEY (company_id, order_id) REFERENCES public.sales_order(company_id, id),
  FOREIGN KEY (company_id, store_id) REFERENCES public.retail_store(company_id, id),
  FOREIGN KEY (company_id, lot_id) REFERENCES public.inventory_lot(company_id, id),
  FOREIGN KEY (company_id, distributor_id) REFERENCES public.distributor(company_id, membership_id)
);
CREATE INDEX consignment_sale_stock_idx ON public.consignment_sale(company_id, store_id, lot_id, sold_on);
ALTER TABLE public.consignment_sale ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consignment_sale FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.consignment_sale FROM PUBLIC;
GRANT SELECT ON public.consignment_sale TO erp_runtime;
CREATE POLICY consignment_sale_read ON public.consignment_sale FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (
  SELECT 1 FROM public.retail_store s WHERE s.id = store_id AND s.company_id = consignment_sale.company_id
));

CREATE FUNCTION erp_private.record_consignment_sale(
  request_id uuid, branch_id uuid, batch_id uuid, sale_date date, units bigint, direct_sale boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  branch public.retail_store%ROWTYPE;
  customer_record public.customer%ROWTYPE;
  item public.product%ROWTYPE;
  agreement public.consignment_terms%ROWTYPE;
  expiry date;
  unit_price bigint;
  total numeric;
  remaining numeric;
  sale_mode text := CASE WHEN direct_sale THEN 'DIRECT' ELSE 'CONSIGNMENT' END;
  next_number integer;
  author uuid := erp_private.actor_id();
BEGIN
  SELECT * INTO branch FROM public.retail_store s WHERE s.id = branch_id AND erp_private.in_scope(s.company_id)
    AND (erp_private.has_role(s.company_id, ARRAY['OWNER','ADMIN']) OR EXISTS (
      SELECT 1 FROM public.membership m WHERE m.id = s.distributor_id AND m.company_id = s.company_id
        AND m.user_id = author AND m.active AND m.role = 'SALES'
    )) FOR UPDATE;
  IF branch.id IS NULL THEN RAISE EXCEPTION 'Sucursal no disponible'; END IF;
  IF units IS NULL OR units NOT BETWEEN 1 AND 9000000000000 OR sale_date IS NULL THEN
    RAISE EXCEPTION 'Cantidad o fecha inválida';
  END IF;

  PERFORM 1 FROM public.company WHERE id = branch.company_id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM public.consignment_sale x JOIN public.sales_order o ON o.id = x.order_id
    WHERE x.order_id = request_id AND x.store_id = branch_id AND x.lot_id = batch_id
      AND x.sold_on = sale_date AND x.quantity_milli = units AND x.mode = sale_mode AND o.created_by = author
  ) THEN RETURN request_id; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(batch_id::text, 21));
  SELECT l.expires_on INTO expiry FROM public.inventory_lot l WHERE l.id = batch_id AND l.company_id = branch.company_id;
  SELECT p.* INTO item FROM public.inventory_lot l
    JOIN public.product p ON p.id = l.product_id AND p.company_id = l.company_id
    WHERE l.id = batch_id AND l.company_id = branch.company_id;
  IF expiry IS NULL OR sale_date > expiry OR (NOT item.allows_fractional AND units % 1000 <> 0) THEN
    RAISE EXCEPTION 'Lote o cantidad inválidos para la venta';
  END IF;

  IF direct_sale THEN
    INSERT INTO public.consignment_transfer(id,company_id,store_id,lot_id,quantity_milli,delivered_on,created_by,mode)
    VALUES(request_id,branch.company_id,branch_id,batch_id,units,sale_date,author,'DIRECT');
    unit_price := item.price_cents;
  ELSE
  SELECT min(balance) INTO remaining FROM (
    SELECT day, sum(sum(delta)) OVER (ORDER BY day) AS balance
    FROM (
      SELECT t.delivered_on AS day, t.quantity_milli AS delta FROM public.consignment_transfer t
        WHERE t.store_id = branch_id AND t.lot_id = batch_id AND t.mode = 'CONSIGNMENT'
      UNION ALL SELECT x.sold_on, -x.quantity_milli FROM public.consignment_sale x
        WHERE x.store_id = branch_id AND x.lot_id = batch_id AND x.mode = 'CONSIGNMENT'
      UNION ALL SELECT a.occurred_on, -a.quantity_milli FROM public.store_inventory_adjustment a
        WHERE a.store_id=branch_id AND a.lot_id=batch_id AND a.mode='CONSIGNMENT'
      UNION ALL SELECT sale_date, 0::bigint
    ) movements GROUP BY day
  ) balances WHERE day >= sale_date;
  IF remaining < units THEN RAISE EXCEPTION 'Existencias insuficientes en la sucursal'; END IF;

  SELECT * INTO agreement FROM public.consignment_terms
    WHERE company_id = branch.company_id AND store_id = branch_id AND product_id = item.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Falta un acuerdo de precio para este producto'; END IF;
  unit_price := coalesce(agreement.fixed_cents, round(agreement.retail_cents::numeric * (10000 - agreement.store_basis_points) / 10000));
  END IF;
  total := round(unit_price::numeric * units / 1000);
  IF total NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'Importe de venta inválido'; END IF;

  SELECT * INTO customer_record FROM public.customer WHERE id = branch.customer_id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cliente comercial inactivo'; END IF;
  SELECT coalesce(max(number), 0) + 1 INTO next_number FROM public.sales_order WHERE company_id = branch.company_id;
  INSERT INTO public.sales_order(id, company_id, customer_id, number, created_by, store_id, customer_name, subtotal_cents, total_cents)
    VALUES(request_id, branch.company_id, customer_record.id, next_number, author, branch_id, customer_record.name, total, total);
  INSERT INTO public.order_item(id,company_id,order_id,product_id,product_name,unit,quantity_milli,price_cents,total_cents)
    VALUES(gen_random_uuid(),branch.company_id,request_id,item.id,item.name,item.unit,units,unit_price,total);
  UPDATE public.sales_order SET status = 'CONFIRMED', confirmed_at = sale_date::timestamp AT TIME ZONE
    (SELECT timezone FROM public.company WHERE id = branch.company_id), delivery_status = 'DELIVERED', delivery_date = sale_date, version = 1
    WHERE id = request_id;
  INSERT INTO public.consignment_sale VALUES(request_id,branch.company_id,branch_id,batch_id,branch.distributor_id,
    sale_date,sale_mode,units,
    (SELECT commission_basis_points FROM public.distributor WHERE company_id=branch.company_id AND membership_id=branch.distributor_id),
    unit_price,agreement.retail_cents,agreement.store_basis_points);
  INSERT INTO public.audit_event(id,company_id,actor_id,action,entity_id,details)
    VALUES(gen_random_uuid(),branch.company_id,author,CASE WHEN direct_sale THEN 'direct_sale.recorded' ELSE 'consignment_sale.recorded' END,request_id::text,
      jsonb_build_object('storeId',branch_id,'lotId',batch_id,'totalCents',total::text));
  RETURN request_id;
END $$;
REVOKE ALL ON FUNCTION erp_private.record_consignment_sale(uuid,uuid,uuid,date,bigint,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.record_consignment_sale(uuid,uuid,uuid,date,bigint,boolean) TO erp_runtime;

CREATE FUNCTION erp_private.next_sales_order_number(target uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN erp_private.in_scope(target) AND erp_private.has_role(target, ARRAY['OWNER','ADMIN','SALES'])
    THEN (SELECT coalesce(max(number), 0) + 1 FROM public.sales_order WHERE company_id = target) END
$$;
REVOKE ALL ON FUNCTION erp_private.next_sales_order_number(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.next_sales_order_number(uuid) TO erp_runtime;

CREATE OR REPLACE FUNCTION erp_private.order_paid(target uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(p.amount_cents),0)::bigint FROM public.payment p JOIN public.sales_order o ON o.id=p.order_id
 WHERE o.id=target AND erp_private.in_scope(o.company_id) AND erp_private.has_role(o.company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER'])
 AND (CASE WHEN o.store_id IS NULL
   THEN NOT erp_private.is_scoped_sales(o.company_id) OR o.created_by = erp_private.actor_id()
   ELSE erp_private.has_role(o.company_id, ARRAY['OWNER','ADMIN']) OR EXISTS (
     SELECT 1 FROM public.retail_store s JOIN public.membership m
       ON m.company_id = s.company_id AND m.id = s.distributor_id
     WHERE s.id = o.store_id AND s.company_id = o.company_id AND m.active AND m.user_id = erp_private.actor_id()
   ) END)
 AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id)
$$;

CREATE OR REPLACE FUNCTION erp_private.order_paid_at(target uuid, cutoff timestamptz) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(p.amount_cents),0)::bigint FROM public.payment p JOIN public.sales_order o ON o.id=p.order_id
 WHERE o.id=target AND erp_private.in_scope(o.company_id) AND erp_private.has_role(o.company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']) AND p.paid_at<cutoff
 AND (CASE WHEN o.store_id IS NULL
   THEN NOT erp_private.is_scoped_sales(o.company_id) OR o.created_by = erp_private.actor_id()
   ELSE erp_private.has_role(o.company_id, ARRAY['OWNER','ADMIN']) OR EXISTS (
     SELECT 1 FROM public.retail_store s JOIN public.membership m
       ON m.company_id = s.company_id AND m.id = s.distributor_id
     WHERE s.id = o.store_id AND s.company_id = o.company_id AND m.active AND m.user_id = erp_private.actor_id()
   ) END)
 AND NOT EXISTS (SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=p.id)
$$;

CREATE TABLE public.retail_sellthrough (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  store_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 9000000000000),
  sold_on date NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profile(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, store_id) REFERENCES public.retail_store(company_id, id),
  FOREIGN KEY (company_id, lot_id) REFERENCES public.inventory_lot(company_id, id)
);
CREATE INDEX retail_sellthrough_stock_idx ON public.retail_sellthrough(company_id, store_id, lot_id, sold_on);
ALTER TABLE public.retail_sellthrough ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retail_sellthrough FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.retail_sellthrough FROM PUBLIC;
GRANT SELECT, INSERT ON public.retail_sellthrough TO erp_runtime;
CREATE POLICY sellthrough_read ON public.retail_sellthrough FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.retail_store s
  WHERE s.id = store_id AND s.company_id = retail_sellthrough.company_id));
CREATE POLICY sellthrough_insert ON public.retail_sellthrough FOR INSERT TO erp_runtime
WITH CHECK (erp_private.in_scope(company_id) AND created_by = erp_private.actor_id()
  AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','SALES'])
  AND EXISTS (SELECT 1 FROM public.retail_store s WHERE s.id = store_id AND s.company_id = retail_sellthrough.company_id));

CREATE FUNCTION erp_private.guard_retail_sellthrough() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE remaining numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.retail_store s WHERE s.id = NEW.store_id AND s.company_id = NEW.company_id) THEN
    RAISE EXCEPTION 'Sucursal no disponible';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.lot_id::text, 21));
  IF EXISTS (SELECT 1 FROM public.retail_sellthrough x WHERE x.id = NEW.id
      AND x.company_id = NEW.company_id AND x.store_id = NEW.store_id AND x.lot_id = NEW.lot_id
      AND x.quantity_milli = NEW.quantity_milli AND x.sold_on = NEW.sold_on AND x.created_by = NEW.created_by) THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.inventory_lot l JOIN public.product p ON p.company_id = l.company_id AND p.id = l.product_id
    WHERE l.company_id = NEW.company_id AND l.id = NEW.lot_id AND NEW.sold_on <= l.expires_on
      AND (p.allows_fractional OR NEW.quantity_milli % 1000 = 0)
  ) THEN RAISE EXCEPTION 'Lote o cantidad inválidos para la venta'; END IF;
  SELECT min(balance) INTO remaining FROM (
    SELECT day, sum(sum(delta)) OVER (ORDER BY day) AS balance FROM (
      SELECT delivered_on AS day, quantity_milli AS delta FROM public.consignment_transfer
        WHERE store_id = NEW.store_id AND lot_id = NEW.lot_id AND mode = 'DIRECT'
      UNION ALL SELECT sold_on, -quantity_milli FROM public.retail_sellthrough
        WHERE store_id = NEW.store_id AND lot_id = NEW.lot_id
      UNION ALL SELECT a.occurred_on, -a.quantity_milli FROM public.store_inventory_adjustment a
        WHERE a.store_id=NEW.store_id AND a.lot_id=NEW.lot_id AND a.mode='DIRECT'
      UNION ALL SELECT NEW.sold_on, 0::bigint
    ) x GROUP BY day
  ) balances WHERE day >= NEW.sold_on;
  IF remaining < NEW.quantity_milli THEN RAISE EXCEPTION 'Existencias compradas insuficientes en la sucursal'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.guard_retail_sellthrough() FROM PUBLIC;
CREATE TRIGGER guard_retail_sellthrough BEFORE INSERT ON public.retail_sellthrough
FOR EACH ROW EXECUTE FUNCTION erp_private.guard_retail_sellthrough();
