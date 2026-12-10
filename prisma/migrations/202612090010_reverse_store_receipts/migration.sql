CREATE TABLE public.store_receipt_reversal (
  company_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 200),
  reversed_by uuid NOT NULL REFERENCES public.profile(id),
  reversed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, receipt_id),
  FOREIGN KEY (company_id, receipt_id) REFERENCES public.store_receipt(company_id, id)
);
ALTER TABLE public.store_receipt_reversal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_receipt_reversal FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_receipt_reversal FROM PUBLIC;
GRANT SELECT ON public.store_receipt_reversal TO erp_runtime;
CREATE POLICY store_receipt_reversal_read ON public.store_receipt_reversal FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.store_receipt r
  WHERE r.company_id = store_receipt_reversal.company_id AND r.id = receipt_id));

CREATE FUNCTION erp_private.reverse_store_receipt(receipt uuid, explanation text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE original public.store_receipt%ROWTYPE;
DECLARE author uuid := erp_private.actor_id();
DECLARE available bigint;
DECLARE applied record;
DECLARE reversal_time timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO original FROM public.store_receipt r
  WHERE r.id = receipt AND erp_private.in_scope(r.company_id)
    AND erp_private.has_role(r.company_id, ARRAY['OWNER','ADMIN']) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recibo no disponible'; END IF;
  IF explanation IS NULL OR length(trim(explanation)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Indica el motivo de la reversión';
  END IF;
  IF EXISTS (SELECT 1 FROM public.store_receipt_reversal x WHERE x.company_id=original.company_id AND x.receipt_id=receipt) THEN
    IF EXISTS (SELECT 1 FROM public.store_receipt_reversal x WHERE x.company_id=original.company_id
      AND x.receipt_id=receipt AND x.reason=trim(explanation) AND x.reversed_by=author) THEN RETURN receipt; END IF;
    RAISE EXCEPTION 'El recibo ya fue revertido';
  END IF;

  IF original.custodian_id IS NOT NULL THEN
    -- Serialize against handoffs for the same distributor.
    PERFORM 1 FROM public.distributor d WHERE d.company_id=original.company_id
      AND d.membership_id=original.custodian_id FOR UPDATE;
    SELECT b.balance INTO available FROM erp_private.custody_balances(original.company_id) b
      WHERE b.distributor_id=original.custodian_id;
    IF available IS NULL OR available < original.amount_cents THEN
      RAISE EXCEPTION 'La reversión dejaría un saldo negativo en custodia';
    END IF;
  END IF;

  FOR applied IN SELECT p.id AS payment_id, p.order_id
    FROM public.store_receipt_application a JOIN public.payment p
      ON p.company_id=a.company_id AND p.id=a.payment_id
    WHERE a.company_id=original.company_id AND a.receipt_id=receipt ORDER BY p.order_id
  LOOP
    PERFORM 1 FROM public.sales_order o WHERE o.company_id=original.company_id AND o.id=applied.order_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.store_sale_return r WHERE r.order_id=applied.order_id
        AND (r.credit_cents>0 OR r.refund_cents>0)) THEN
      RAISE EXCEPTION 'El pedido tiene una devolución liquidada';
    END IF;
    INSERT INTO public.payment_reversal(id,company_id,payment_id,reason,created_by,created_at)
      VALUES(gen_random_uuid(),original.company_id,applied.payment_id,trim(explanation),author,reversal_time);
  END LOOP;

  INSERT INTO public.store_receipt_reversal
    VALUES(original.company_id,receipt,trim(explanation),author,reversal_time);
  INSERT INTO public.audit_event(id,company_id,actor_id,action,entity_id,details)
    VALUES(gen_random_uuid(),original.company_id,author,'store_receipt.reversed',receipt::text,
      jsonb_build_object('storeId',original.store_id,'reason',trim(explanation)));
  RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION erp_private.reverse_store_receipt(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.reverse_store_receipt(uuid,text) TO erp_runtime;
