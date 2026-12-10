CREATE FUNCTION erp_private.guard_store_inventory_adjustment() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE remaining numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.retail_store s WHERE s.id=NEW.store_id AND s.company_id=NEW.company_id) THEN
    RAISE EXCEPTION 'Sucursal no disponible';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.lot_id::text,21));
  IF EXISTS (SELECT 1 FROM public.store_inventory_adjustment a WHERE a.id=NEW.id AND
    (a.company_id,a.store_id,a.lot_id,a.mode,a.kind,a.quantity_milli,a.occurred_on,a.reason,a.created_by)
    = (NEW.company_id,NEW.store_id,NEW.lot_id,NEW.mode,NEW.kind,NEW.quantity_milli,NEW.occurred_on,NEW.reason,NEW.created_by))
  THEN RETURN NULL; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.inventory_lot l JOIN public.product p ON p.company_id=l.company_id AND p.id=l.product_id
    WHERE l.company_id=NEW.company_id AND l.id=NEW.lot_id AND (p.allows_fractional OR NEW.quantity_milli % 1000 = 0)
      AND (NEW.kind<>'RETURN_AVAILABLE' OR NEW.occurred_on <= l.expires_on)
  ) THEN RAISE EXCEPTION 'Lote o cantidad inválidos para el movimiento'; END IF;

  SELECT min(balance) INTO remaining FROM (
    SELECT day,sum(sum(delta)) OVER (ORDER BY day) AS balance FROM (
      SELECT delivered_on AS day,quantity_milli AS delta FROM public.consignment_transfer
        WHERE store_id=NEW.store_id AND lot_id=NEW.lot_id AND mode=NEW.mode
      UNION ALL SELECT sold_on,-quantity_milli FROM public.consignment_sale
        WHERE store_id=NEW.store_id AND lot_id=NEW.lot_id AND mode='CONSIGNMENT' AND NEW.mode='CONSIGNMENT'
      UNION ALL SELECT sold_on,-quantity_milli FROM public.retail_sellthrough
        WHERE store_id=NEW.store_id AND lot_id=NEW.lot_id AND NEW.mode='DIRECT'
      UNION ALL SELECT occurred_on,-quantity_milli FROM public.store_inventory_adjustment
        WHERE store_id=NEW.store_id AND lot_id=NEW.lot_id AND mode=NEW.mode
      UNION ALL SELECT NEW.occurred_on,0::bigint
    ) stock GROUP BY day
  ) balances WHERE day >= NEW.occurred_on;

  IF remaining < NEW.quantity_milli THEN RAISE EXCEPTION 'Existencias insuficientes en la sucursal'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_private.guard_store_inventory_adjustment() FROM PUBLIC;
CREATE TRIGGER guard_store_inventory_adjustment BEFORE INSERT ON public.store_inventory_adjustment
FOR EACH ROW EXECUTE FUNCTION erp_private.guard_store_inventory_adjustment();
