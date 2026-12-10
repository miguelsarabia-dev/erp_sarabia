CREATE TABLE public.store_sale_return (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  order_id uuid NOT NULL,
  quantity_milli bigint NOT NULL CHECK (quantity_milli > 0),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  debt_reduction_cents bigint NOT NULL CHECK (debt_reduction_cents >= 0),
  credit_cents bigint NOT NULL CHECK (credit_cents >= 0),
  refund_cents bigint NOT NULL CHECK (refund_cents >= 0),
  refund_source public."FundLocation",
  refund_expense_id uuid UNIQUE,
  product_condition text CHECK (product_condition IN ('AVAILABLE','QUARANTINE')),
  received_on date,
  movement_id uuid,
  CHECK ((product_condition IS NULL) = (received_on IS NULL)),
  CHECK ((refund_cents > 0) = (refund_expense_id IS NOT NULL)),
  FOREIGN KEY (company_id,refund_expense_id) REFERENCES public.expense(company_id,id),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 200),
  created_by uuid NOT NULL REFERENCES public.profile(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id,id),
  FOREIGN KEY (company_id,order_id) REFERENCES public.sales_order(company_id,id),
  CHECK (debt_reduction_cents + credit_cents + refund_cents = amount_cents),
  CHECK (credit_cents = 0 OR refund_cents = 0),
  CHECK ((refund_cents > 0) = (refund_source IS NOT NULL)),
  CHECK (refund_source IS DISTINCT FROM 'DISTRIBUTOR_CUSTODY'::public."FundLocation")
);
CREATE INDEX store_sale_return_order_idx ON public.store_sale_return(company_id,order_id);
CREATE TABLE public.store_credit_application (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  return_id uuid NOT NULL,
  order_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  created_by uuid NOT NULL REFERENCES public.profile(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id,return_id) REFERENCES public.store_sale_return(company_id,id),
  FOREIGN KEY (company_id,order_id) REFERENCES public.sales_order(company_id,id)
);
CREATE INDEX store_credit_target_idx ON public.store_credit_application(company_id,order_id);
CREATE INDEX store_credit_source_idx ON public.store_credit_application(company_id,return_id);

DO $$ DECLARE rel text; BEGIN
  FOREACH rel IN ARRAY ARRAY['store_sale_return','store_credit_application'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',rel);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',rel);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',rel);
    EXECUTE format('GRANT SELECT ON public.%I TO erp_runtime',rel);
    EXECUTE format('CREATE POLICY scoped_read ON public.%I FOR SELECT TO erp_runtime USING
      (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.sales_order o WHERE o.id=order_id))',rel);
  END LOOP;
END $$;

CREATE FUNCTION erp_private.store_order_balance(target uuid) RETURNS bigint
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT greatest(0,o.total_cents - erp_private.order_paid(o.id)
    - coalesce((SELECT sum(r.debt_reduction_cents) FROM public.store_sale_return r WHERE r.order_id=o.id),0)
    - coalesce((SELECT sum(a.amount_cents) FROM public.store_credit_application a WHERE a.order_id=o.id),0))::bigint
  FROM public.sales_order o WHERE o.id=target
$$;
REVOKE ALL ON FUNCTION erp_private.store_order_balance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.store_order_balance(uuid) TO erp_runtime;

CREATE FUNCTION erp_private.record_commercial_return(
  request_id uuid, target uuid, units bigint, resolution text, source public."FundLocation", explanation text,
  condition_after_return text DEFAULT NULL, arrival date DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE original public.sales_order%ROWTYPE;
DECLARE sale public.consignment_sale%ROWTYPE;
DECLARE previous public.store_sale_return%ROWTYPE;
DECLARE already_returned bigint;
DECLARE returned_value bigint;
DECLARE debt bigint;
DECLARE excess bigint;
DECLARE expiry date;
DECLARE refund_expense uuid;
DECLARE physical_movement uuid;
DECLARE store_stock numeric;
DECLARE operation_time timestamptz := clock_timestamp();
DECLARE author uuid := erp_private.actor_id();
BEGIN
  SELECT * INTO original FROM public.sales_order o WHERE o.id=target AND o.store_id IS NOT NULL
    AND o.status='CONFIRMED' AND erp_private.in_scope(o.company_id)
    AND erp_private.has_role(o.company_id,ARRAY['OWNER','ADMIN']) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venta de sucursal no disponible'; END IF;
  SELECT * INTO sale FROM public.consignment_sale WHERE order_id=target;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venta de sucursal no disponible'; END IF;
  IF units IS NULL OR units < 1 OR resolution NOT IN ('CREDIT','REFUND')
    OR explanation IS NULL OR length(trim(explanation)) NOT BETWEEN 1 AND 200
  THEN RAISE EXCEPTION 'Datos de devolución inválidos'; END IF;

  IF (condition_after_return IS NULL) <> (arrival IS NULL)
     OR condition_after_return IS NOT NULL AND condition_after_return NOT IN ('AVAILABLE','QUARANTINE')
  THEN RAISE EXCEPTION 'Indica la fecha y condición del producto devuelto'; END IF;

  SELECT * INTO previous FROM public.store_sale_return WHERE id=request_id;
  IF FOUND THEN
    IF previous.order_id=target AND previous.quantity_milli=units AND previous.reason=trim(explanation)
       AND previous.created_by=author AND previous.product_condition IS NOT DISTINCT FROM condition_after_return
       AND previous.received_on IS NOT DISTINCT FROM arrival AND (previous.refund_cents=0 AND resolution='CREDIT'
         OR previous.refund_cents>0 AND resolution='REFUND' AND previous.refund_source=source
         OR previous.amount_cents=previous.debt_reduction_cents)
    THEN RETURN request_id; END IF;
    RAISE EXCEPTION 'La solicitud ya fue utilizada con otros datos';
  END IF;

  IF EXISTS (SELECT 1 FROM public.inventory_lot l JOIN public.product p ON p.company_id=l.company_id AND p.id=l.product_id
     WHERE l.id=sale.lot_id AND NOT p.allows_fractional AND units % 1000 <> 0)
    THEN RAISE EXCEPTION 'El producto requiere unidades enteras'; END IF;
  SELECT coalesce(sum(quantity_milli),0) INTO already_returned FROM public.store_sale_return WHERE order_id=target;
  IF units > sale.quantity_milli - already_returned THEN RAISE EXCEPTION 'La cantidad supera la venta pendiente de devolver'; END IF;
  returned_value := round((already_returned + units)::numeric * sale.unit_cents / 1000)
    - round(already_returned::numeric * sale.unit_cents / 1000);
  IF returned_value <= 0 THEN RAISE EXCEPTION 'Importe de devolución inválido'; END IF;
  debt := least(returned_value, erp_private.store_order_balance(target));
  excess := returned_value - debt;
  IF excess > 0 AND resolution='REFUND' AND (source IS NULL OR source='DISTRIBUTOR_CUSTODY')
    THEN RAISE EXCEPTION 'Selecciona el origen del reembolso'; END IF;

  IF arrival IS NOT NULL THEN
    IF arrival < sale.sold_on THEN RAISE EXCEPTION 'La devolución no puede ser anterior a la venta'; END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(sale.lot_id::text,21));
    SELECT l.expires_on INTO expiry FROM public.inventory_lot l WHERE l.id=sale.lot_id AND l.company_id=sale.company_id;
    IF condition_after_return='AVAILABLE' AND arrival > expiry
      THEN RAISE EXCEPTION 'El producto vencido debe ingresar a cuarentena'; END IF;

    IF sale.mode='DIRECT' THEN
      SELECT min(balance) INTO store_stock FROM (
        SELECT day,sum(sum(delta)) OVER (ORDER BY day) AS balance FROM (
          SELECT delivered_on AS day,quantity_milli AS delta FROM public.consignment_transfer
            WHERE store_id=sale.store_id AND lot_id=sale.lot_id AND mode='DIRECT'
          UNION ALL SELECT sold_on,-quantity_milli FROM public.retail_sellthrough
            WHERE store_id=sale.store_id AND lot_id=sale.lot_id
          UNION ALL SELECT occurred_on,-quantity_milli FROM public.store_inventory_adjustment
            WHERE store_id=sale.store_id AND lot_id=sale.lot_id AND mode='DIRECT'
          UNION ALL SELECT arrival,0::bigint
        ) movements GROUP BY day
      ) balances WHERE day>=arrival;
      IF store_stock<units THEN RAISE EXCEPTION 'Existencias compradas insuficientes para devolver'; END IF;
      physical_movement := request_id;
      INSERT INTO public.store_inventory_adjustment(id,company_id,store_id,lot_id,mode,kind,quantity_milli,occurred_on,reason,created_by)
      VALUES(physical_movement,sale.company_id,sale.store_id,sale.lot_id,'DIRECT',
        CASE WHEN condition_after_return='AVAILABLE' THEN 'RETURN_AVAILABLE' ELSE 'RETURN_QUARANTINE' END,
        units,arrival,trim(explanation),author);
    ELSIF condition_after_return='AVAILABLE' THEN
      physical_movement := request_id;
      INSERT INTO public.inventory_receipt(id,company_id,lot_id,quantity_milli,origin,received_on,created_by)
        VALUES(physical_movement,sale.company_id,sale.lot_id,units,'COMMERCIAL_RETURN',arrival,author);
    END IF;
  END IF;

  IF excess>0 AND resolution='REFUND' THEN
    refund_expense := request_id;
    INSERT INTO public.expense(id,company_id,concept,category,amount_cents,spent_at,responsible,fund_location,created_by,paid_at)
    VALUES(refund_expense,original.company_id,'Reembolso de pedido #' || original.number,'Reembolsos',excess,
      operation_time,original.customer_name,source,author,operation_time);
  END IF;

  INSERT INTO public.store_sale_return(id,company_id,order_id,quantity_milli,amount_cents,debt_reduction_cents,
    credit_cents,refund_cents,refund_source,refund_expense_id,product_condition,received_on,movement_id,reason,created_by)
  VALUES(request_id,original.company_id,target,units,returned_value,debt,
    CASE WHEN resolution='CREDIT' THEN excess ELSE 0 END,
    CASE WHEN resolution='REFUND' THEN excess ELSE 0 END,
    CASE WHEN resolution='REFUND' AND excess>0 THEN source END,refund_expense,condition_after_return,arrival,physical_movement,trim(explanation),author);
  INSERT INTO public.audit_event(id,company_id,actor_id,action,entity_id,details)
    VALUES(gen_random_uuid(),original.company_id,author,'store_sale.returned',target::text,
      jsonb_build_object('returnId',request_id,'amountCents',returned_value::text));
  RETURN request_id;
END $$;

CREATE FUNCTION erp_private.apply_store_credit(request_id uuid, credit uuid, target uuid, amount bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE original public.store_sale_return%ROWTYPE;
DECLARE destination public.sales_order%ROWTYPE;
DECLARE available bigint;
DECLARE author uuid := erp_private.actor_id();
BEGIN
  SELECT * INTO original FROM public.store_sale_return r WHERE r.id=credit AND erp_private.in_scope(r.company_id)
    AND erp_private.has_role(r.company_id,ARRAY['OWNER','ADMIN']) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Saldo a favor no disponible'; END IF;
  SELECT o.* INTO destination FROM public.sales_order o JOIN public.sales_order origin ON origin.id=original.order_id
    WHERE o.id=target AND o.company_id=original.company_id AND o.store_id=origin.store_id AND o.id<>origin.id
      AND o.status='CONFIRMED' FOR UPDATE OF o;
  IF NOT FOUND THEN RAISE EXCEPTION 'Selecciona otro pedido confirmado de la misma sucursal'; END IF;
  IF EXISTS (SELECT 1 FROM public.store_credit_application a WHERE a.id=request_id AND a.company_id=original.company_id
    AND a.return_id=credit AND a.order_id=target AND a.amount_cents=amount AND a.created_by=author)
    THEN RETURN request_id; END IF;
  SELECT original.credit_cents - coalesce(sum(a.amount_cents),0) INTO available
    FROM public.store_credit_application a WHERE a.return_id=credit;
  IF amount IS NULL OR amount <= 0 OR amount > available OR amount > erp_private.store_order_balance(target)
    THEN RAISE EXCEPTION 'El importe supera el crédito o el saldo del pedido'; END IF;
  INSERT INTO public.store_credit_application(id,company_id,return_id,order_id,amount_cents,created_by)
    VALUES(request_id,original.company_id,credit,target,amount,author);
  INSERT INTO public.audit_event(id,company_id,actor_id,action,entity_id,details)
    VALUES(gen_random_uuid(),original.company_id,author,'store_credit.applied',target::text,
      jsonb_build_object('returnId',credit,'amountCents',amount::text));
  RETURN request_id;
END $$;
REVOKE ALL ON FUNCTION erp_private.record_commercial_return(uuid,uuid,bigint,text,public."FundLocation",text,text,date),
  erp_private.apply_store_credit(uuid,uuid,uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.record_commercial_return(uuid,uuid,bigint,text,public."FundLocation",text,text,date),
  erp_private.apply_store_credit(uuid,uuid,uuid,bigint) TO erp_runtime;

CREATE OR REPLACE FUNCTION erp_private.guard_payment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE o public.sales_order;
BEGIN
  SELECT * INTO o FROM public.sales_order WHERE id=NEW.order_id AND company_id=NEW.company_id FOR UPDATE;
  IF o.status IS DISTINCT FROM 'CONFIRMED'::public."OrderStatus" THEN RAISE EXCEPTION 'Payment requires confirmed order'; END IF;
  IF NEW.amount_cents > erp_private.store_order_balance(o.id) THEN RAISE EXCEPTION 'Payment exceeds balance'; END IF;
  RETURN NEW;
END $$;

CREATE POLICY protect_refund_expense ON public.expense AS RESTRICTIVE FOR UPDATE TO erp_runtime
USING (NOT EXISTS (SELECT 1 FROM public.store_sale_return r WHERE r.company_id=expense.company_id AND r.refund_expense_id=expense.id));
