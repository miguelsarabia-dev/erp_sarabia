ALTER TABLE public.store_inventory_adjustment ADD UNIQUE (company_id,id);
CREATE TABLE public.store_loss_resolution (
  company_id uuid NOT NULL,
  adjustment_id uuid NOT NULL,
  charge_order_id uuid UNIQUE,
  charge_cents bigint NOT NULL CHECK (charge_cents BETWEEN 0 AND 9000000000000),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 200),
  resolved_by uuid NOT NULL REFERENCES public.profile(id),
  resolved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id,adjustment_id),
  FOREIGN KEY (company_id,adjustment_id) REFERENCES public.store_inventory_adjustment(company_id,id),
  FOREIGN KEY (company_id,charge_order_id) REFERENCES public.sales_order(company_id,id),
  CHECK ((charge_cents = 0) = (charge_order_id IS NULL))
);
ALTER TABLE public.store_loss_resolution ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_loss_resolution FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_loss_resolution FROM PUBLIC;
GRANT SELECT ON public.store_loss_resolution TO erp_runtime;
CREATE POLICY loss_resolution_read ON public.store_loss_resolution FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.store_inventory_adjustment a
  WHERE a.company_id=store_loss_resolution.company_id AND a.id=adjustment_id));

CREATE FUNCTION erp_private.resolve_store_loss(adjustment uuid, charge bigint, explanation text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE movement public.store_inventory_adjustment%ROWTYPE;
DECLARE branch public.retail_store%ROWTYPE;
DECLARE previous public.store_loss_resolution%ROWTYPE;
DECLARE item public.product%ROWTYPE;
DECLARE customer_name text;
DECLARE charge_id uuid;
DECLARE author uuid := erp_private.actor_id();
BEGIN
  SELECT * INTO movement FROM public.store_inventory_adjustment a
  WHERE a.id=adjustment AND a.kind='LOSS' AND a.mode='CONSIGNMENT' AND erp_private.in_scope(a.company_id)
    AND erp_private.has_role(a.company_id, ARRAY['OWNER','ADMIN']) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Merma de consignación no disponible'; END IF;
  IF charge IS NULL OR charge NOT BETWEEN 0 AND 9000000000000 OR explanation IS NULL
     OR length(trim(explanation)) NOT BETWEEN 1 AND 200
  THEN RAISE EXCEPTION 'Indica un importe y un motivo válidos'; END IF;

  SELECT * INTO previous FROM public.store_loss_resolution WHERE company_id=movement.company_id AND adjustment_id=adjustment;
  IF FOUND THEN
    IF previous.charge_cents=charge AND previous.reason=trim(explanation) AND previous.resolved_by=author
      THEN RETURN previous.charge_order_id; END IF;
    RAISE EXCEPTION 'La merma ya tiene una resolución';
  END IF;

  IF charge > 0 THEN
    SELECT * INTO branch FROM public.retail_store WHERE company_id=movement.company_id AND id=movement.store_id;
    PERFORM 1 FROM public.company WHERE id=movement.company_id FOR UPDATE;
    SELECT name INTO customer_name FROM public.customer WHERE company_id=movement.company_id AND id=branch.customer_id;
    SELECT p.* INTO item FROM public.inventory_lot l JOIN public.product p
      ON p.company_id=l.company_id AND p.id=l.product_id WHERE l.company_id=movement.company_id AND l.id=movement.lot_id;
    charge_id := gen_random_uuid();
    INSERT INTO public.sales_order(id,company_id,customer_id,number,created_by,store_id,customer_name,subtotal_cents,total_cents,notes)
      VALUES(charge_id,movement.company_id,branch.customer_id,erp_private.next_sales_order_number(movement.company_id),
        author,branch.id,customer_name,charge,charge,'Cargo por merma autorizada');
    INSERT INTO public.order_item(id,company_id,order_id,product_id,product_name,unit,quantity_milli,price_cents,total_cents)
      VALUES(gen_random_uuid(),movement.company_id,charge_id,item.id,'Cargo por merma: ' || item.name,'cargo',1000,charge,charge);
    UPDATE public.sales_order SET status='CONFIRMED',confirmed_at=now(),delivery_status='DELIVERED',version=1 WHERE id=charge_id;
  END IF;

  INSERT INTO public.store_loss_resolution(company_id,adjustment_id,charge_order_id,charge_cents,reason,resolved_by)
    VALUES(movement.company_id,adjustment,charge_id,charge,trim(explanation),author);
  INSERT INTO public.audit_event(id,company_id,actor_id,action,entity_id,details)
    VALUES(gen_random_uuid(),movement.company_id,author,'store_loss.resolved',adjustment::text,
      jsonb_build_object('chargeOrderId',charge_id,'chargeCents',charge::text,'reason',trim(explanation)));
  RETURN charge_id;
END $$;
REVOKE ALL ON FUNCTION erp_private.resolve_store_loss(uuid,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.resolve_store_loss(uuid,bigint,text) TO erp_runtime;
