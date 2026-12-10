CREATE TABLE public.store_receipt (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  store_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 9000000000000),
  destination public."FundLocation" NOT NULL,
  custodian_id uuid,
  paid_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profile(id),
  UNIQUE (company_id,id),
  CHECK ((destination = 'DISTRIBUTOR_CUSTODY') = (custodian_id IS NOT NULL)),
  FOREIGN KEY (company_id,custodian_id) REFERENCES public.distributor(company_id,membership_id),
  FOREIGN KEY (company_id,store_id) REFERENCES public.retail_store(company_id,id)
);
CREATE TABLE public.store_receipt_application (
  company_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  PRIMARY KEY (company_id,receipt_id,payment_id),
  UNIQUE (company_id,payment_id),
  FOREIGN KEY (company_id,receipt_id) REFERENCES public.store_receipt(company_id,id),
  FOREIGN KEY (company_id,payment_id) REFERENCES public.payment(company_id,id)
);
ALTER TABLE public.store_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_receipt FORCE ROW LEVEL SECURITY;
ALTER TABLE public.store_receipt_application ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_receipt_application FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_receipt,public.store_receipt_application FROM PUBLIC;
GRANT SELECT ON public.store_receipt,public.store_receipt_application TO erp_runtime;
CREATE POLICY store_receipt_read ON public.store_receipt FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.retail_store s
  WHERE s.company_id = store_receipt.company_id AND s.id = store_id));
CREATE POLICY store_receipt_application_read ON public.store_receipt_application FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.store_receipt r
  WHERE r.company_id = store_receipt_application.company_id AND r.id = receipt_id));

CREATE FUNCTION erp_private.record_store_receipt(
  receipt uuid, branch_id uuid, paid_time timestamptz, fund public."FundLocation", total bigint,
  order_ids uuid[], order_amounts bigint[]
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  branch public.retail_store%ROWTYPE;
  existing public.store_receipt%ROWTYPE;
  entry record;
  payment_key uuid;
  author uuid := erp_private.actor_id();
BEGIN
  SELECT s.* INTO branch FROM public.retail_store s JOIN public.company c ON c.id = s.company_id
  WHERE s.id = branch_id AND erp_private.in_scope(s.company_id) AND c.active AND c.slug = 'nueces-delitte'
    AND (erp_private.has_role(s.company_id, ARRAY['OWNER','ADMIN']) OR EXISTS (
      SELECT 1 FROM public.membership m WHERE m.id = s.distributor_id AND m.company_id = s.company_id
        AND m.user_id = author AND m.active AND m.role = 'SALES'
    )) FOR UPDATE OF s;
  IF branch.id IS NULL THEN RAISE EXCEPTION 'Sucursal no disponible'; END IF;

  IF cardinality(order_ids) IS NULL OR cardinality(order_ids) NOT BETWEEN 1 AND 100
     OR cardinality(order_amounts) IS DISTINCT FROM cardinality(order_ids)
     OR total IS NULL OR total NOT BETWEEN 1 AND 9000000000000 OR fund IS NULL OR paid_time IS NULL
     OR EXISTS (SELECT 1 FROM unnest(order_ids, order_amounts) AS x(id, amount)
       WHERE id IS NULL OR amount IS NULL OR amount NOT BETWEEN 1 AND 9000000000000)
     OR (SELECT count(DISTINCT id) FROM unnest(order_ids) AS x(id)) <> cardinality(order_ids)
     OR (SELECT sum(amount) FROM unnest(order_amounts) AS x(amount)) IS DISTINCT FROM total::numeric
  THEN RAISE EXCEPTION 'El desglose debe coincidir con el importe recibido'; END IF;

  SELECT * INTO existing FROM public.store_receipt WHERE id = receipt;
  IF FOUND THEN
    IF existing.store_id = branch_id AND existing.created_by = author AND existing.paid_at = paid_time
       AND existing.destination = fund AND existing.amount_cents = total AND NOT EXISTS (
         (SELECT id, amount FROM unnest(order_ids, order_amounts) AS x(id, amount))
         EXCEPT
         (SELECT p.order_id,p.amount_cents FROM public.store_receipt_application a
           JOIN public.payment p ON p.id = a.payment_id WHERE a.receipt_id = receipt)
       ) THEN RETURN receipt; END IF;
    RAISE EXCEPTION 'La solicitud ya fue utilizada con otros datos';
  END IF;

  INSERT INTO public.store_receipt VALUES(receipt,branch.company_id,branch_id,total,fund,
    CASE WHEN fund = 'DISTRIBUTOR_CUSTODY' THEN branch.distributor_id END,paid_time,author);
  FOR entry IN SELECT * FROM unnest(order_ids, order_amounts) AS x(id, amount) ORDER BY id LOOP
    IF NOT EXISTS (SELECT 1 FROM public.sales_order o WHERE o.id = entry.id AND o.company_id = branch.company_id
      AND o.store_id = branch_id AND o.status = 'CONFIRMED') THEN
      RAISE EXCEPTION 'Todos los pedidos deben pertenecer a la misma sucursal';
    END IF;
    payment_key := gen_random_uuid();
    INSERT INTO public.payment(id,company_id,order_id,amount_cents,method,fund_location,paid_at,created_by,idempotency_key)
    VALUES(payment_key,branch.company_id,entry.id,entry.amount,'',fund,paid_time,author,receipt::text || ':' || entry.id::text);
    INSERT INTO public.store_receipt_application VALUES(branch.company_id,receipt,payment_key);
  END LOOP;
  INSERT INTO public.audit_event(id,company_id,actor_id,action,entity_id,details)
  VALUES(gen_random_uuid(),branch.company_id,author,'store_receipt.recorded',receipt::text,
    jsonb_build_object('storeId',branch_id,'amountCents',total::text));
  RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION erp_private.record_store_receipt(uuid,uuid,timestamptz,public."FundLocation",bigint,uuid[],bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.record_store_receipt(uuid,uuid,timestamptz,public."FundLocation",bigint,uuid[],bigint[]) TO erp_runtime;
