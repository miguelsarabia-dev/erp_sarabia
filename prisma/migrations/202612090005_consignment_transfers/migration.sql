CREATE TABLE public.consignment_transfer (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  store_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 9000000000000),
  delivered_on date NOT NULL,
  mode text NOT NULL DEFAULT 'CONSIGNMENT' CHECK (mode IN ('CONSIGNMENT','DIRECT')),
  created_by uuid NOT NULL REFERENCES public.profile(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, store_id) REFERENCES public.retail_store(company_id, id),
  FOREIGN KEY (company_id, lot_id) REFERENCES public.inventory_lot(company_id, id)
);
CREATE INDEX consignment_transfer_lot_idx ON public.consignment_transfer(company_id, lot_id, delivered_on);
CREATE INDEX consignment_transfer_store_idx ON public.consignment_transfer(company_id, store_id);
ALTER TABLE public.consignment_transfer ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consignment_transfer FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.consignment_transfer FROM PUBLIC;
DO $$ DECLARE api_role text; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON public.consignment_transfer FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
GRANT SELECT ON public.consignment_transfer TO erp_runtime;
GRANT INSERT (id,company_id,store_id,lot_id,quantity_milli,delivered_on,created_by)
ON public.consignment_transfer TO erp_runtime;

CREATE POLICY transfer_read ON public.consignment_transfer FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (
  SELECT 1 FROM public.retail_store s WHERE s.company_id = consignment_transfer.company_id AND s.id = store_id
));
CREATE POLICY transfer_insert ON public.consignment_transfer FOR INSERT TO erp_runtime
WITH CHECK (
  created_by = erp_private.actor_id() AND erp_private.in_scope(company_id) AND EXISTS (
    SELECT 1 FROM public.retail_store s WHERE s.company_id = consignment_transfer.company_id AND s.id = store_id
  )
);

CREATE POLICY inventory_lot_distribution_read ON public.inventory_lot FOR SELECT TO erp_runtime
USING (
  erp_private.in_scope(company_id) AND EXISTS (
    SELECT 1 FROM public.retail_store s WHERE s.company_id = inventory_lot.company_id
  )
);

CREATE TABLE public.store_inventory_adjustment (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  store_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  mode text NOT NULL CHECK (mode IN ('CONSIGNMENT','DIRECT')),
  kind text NOT NULL CHECK (kind IN ('RETURN_AVAILABLE','RETURN_QUARANTINE','LOSS')),
  quantity_milli bigint NOT NULL CHECK (quantity_milli BETWEEN 1 AND 9000000000000),
  occurred_on date NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 200),
  created_by uuid NOT NULL REFERENCES public.profile(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, store_id) REFERENCES public.retail_store(company_id,id),
  FOREIGN KEY (company_id, lot_id) REFERENCES public.inventory_lot(company_id,id),
  CHECK (mode = 'CONSIGNMENT' OR kind IN ('LOSS','RETURN_AVAILABLE','RETURN_QUARANTINE'))
);
CREATE INDEX store_inventory_adjustment_stock_idx ON public.store_inventory_adjustment(company_id,store_id,lot_id,mode,occurred_on);
CREATE INDEX store_inventory_adjustment_warehouse_idx ON public.store_inventory_adjustment(company_id,lot_id,occurred_on)
WHERE kind = 'RETURN_AVAILABLE';
ALTER TABLE public.store_inventory_adjustment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_inventory_adjustment FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_inventory_adjustment FROM PUBLIC;
GRANT SELECT, INSERT ON public.store_inventory_adjustment TO erp_runtime;
CREATE POLICY store_adjustment_read ON public.store_inventory_adjustment FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.retail_store s
  WHERE s.company_id=store_inventory_adjustment.company_id AND s.id=store_id));
CREATE POLICY store_adjustment_insert ON public.store_inventory_adjustment FOR INSERT TO erp_runtime
WITH CHECK ((mode='CONSIGNMENT' OR kind='LOSS') AND created_by=erp_private.actor_id() AND erp_private.in_scope(company_id)
  AND erp_private.has_role(company_id, ARRAY['OWNER','ADMIN','SALES'])
  AND EXISTS (SELECT 1 FROM public.retail_store s WHERE s.company_id=store_inventory_adjustment.company_id AND s.id=store_id));

CREATE FUNCTION erp_private.guard_consignment_transfer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE expiry date; fractional boolean; minimum_available numeric;
BEGIN
  IF NEW.created_by IS DISTINCT FROM erp_private.actor_id() OR
     erp_private.in_scope(NEW.company_id) IS NOT TRUE OR NOT EXISTS (
       SELECT 1 FROM public.retail_store s
       JOIN public.membership m ON m.company_id = s.company_id AND m.id = s.distributor_id
       WHERE s.company_id = NEW.company_id AND s.id = NEW.store_id AND (
         erp_private.has_role(s.company_id, ARRAY['OWNER','ADMIN']) OR
         (m.active AND m.user_id = erp_private.actor_id())
       )
     ) THEN
    RAISE EXCEPTION 'Sucursal no disponible';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.lot_id::text, 21));
  IF EXISTS (SELECT 1 FROM public.consignment_transfer t WHERE t.id = NEW.id
      AND t.company_id = NEW.company_id AND t.store_id = NEW.store_id
      AND t.lot_id = NEW.lot_id AND t.quantity_milli = NEW.quantity_milli
      AND t.delivered_on = NEW.delivered_on AND t.mode = NEW.mode AND t.created_by = NEW.created_by) THEN
    RETURN NULL;
  END IF;

  SELECT l.expires_on, p.allows_fractional INTO expiry, fractional
  FROM public.inventory_lot l JOIN public.product p ON p.company_id = l.company_id AND p.id = l.product_id
  WHERE l.id = NEW.lot_id AND l.company_id = NEW.company_id AND p.active;
  IF expiry IS NULL OR NEW.delivered_on > expiry OR
     (NOT fractional AND NEW.quantity_milli % 1000 <> 0) THEN
    RAISE EXCEPTION 'Lote o cantidad inválidos para la entrega';
  END IF;

  SELECT min(balance) INTO minimum_available FROM (
    SELECT day, sum(sum(delta)) OVER (ORDER BY day) AS balance
    FROM (
      SELECT r.received_on AS day, r.quantity_milli AS delta FROM public.inventory_receipt r
       WHERE r.company_id = NEW.company_id AND r.lot_id = NEW.lot_id
      UNION ALL
      SELECT t.delivered_on, -t.quantity_milli FROM public.consignment_transfer t
       WHERE t.company_id = NEW.company_id AND t.lot_id = NEW.lot_id
      UNION ALL SELECT a.occurred_on, a.quantity_milli FROM public.store_inventory_adjustment a
       WHERE a.company_id = NEW.company_id AND a.lot_id = NEW.lot_id AND a.kind = 'RETURN_AVAILABLE'
      UNION ALL SELECT NEW.delivered_on, 0::bigint
    ) daily GROUP BY day
  ) timeline WHERE day >= NEW.delivered_on;
  IF minimum_available < NEW.quantity_milli THEN
    RAISE EXCEPTION 'Existencias insuficientes para la fecha de entrega';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION erp_private.guard_consignment_transfer() FROM PUBLIC;
CREATE TRIGGER guard_consignment_transfer BEFORE INSERT ON public.consignment_transfer
FOR EACH ROW EXECUTE FUNCTION erp_private.guard_consignment_transfer();
