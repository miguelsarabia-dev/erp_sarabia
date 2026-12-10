CREATE POLICY payment_custody_protected ON public.payment AS RESTRICTIVE FOR INSERT TO erp_runtime
WITH CHECK (fund_location IS DISTINCT FROM 'DISTRIBUTOR_CUSTODY'::public."FundLocation");
CREATE POLICY expense_custody_protected ON public.expense AS RESTRICTIVE FOR ALL TO erp_runtime
WITH CHECK (fund_location IS DISTINCT FROM 'DISTRIBUTOR_CUSTODY'::public."FundLocation");

CREATE TABLE public.custody_handoff (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  distributor_id uuid NOT NULL,
  destination public."FundLocation" NOT NULL CHECK (destination <> 'DISTRIBUTOR_CUSTODY'),
  amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 9000000000000),
  handed_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profile(id),
  FOREIGN KEY (company_id, distributor_id) REFERENCES public.distributor(company_id,membership_id)
);
CREATE INDEX custody_handoff_distributor_idx ON public.custody_handoff(company_id,distributor_id);
ALTER TABLE public.custody_handoff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custody_handoff FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.custody_handoff FROM PUBLIC;
GRANT SELECT ON public.custody_handoff TO erp_runtime;
CREATE POLICY custody_handoff_read ON public.custody_handoff FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.distributor d
  WHERE d.company_id = custody_handoff.company_id AND d.membership_id = distributor_id));

CREATE FUNCTION erp_private.custody_balances(target uuid)
RETURNS TABLE(distributor_id uuid, name text, balance bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.membership_id,p.name,
   (coalesce((SELECT sum(pay.amount_cents) FROM public.store_receipt r
      JOIN public.store_receipt_application a ON a.company_id=r.company_id AND a.receipt_id=r.id
      JOIN public.payment pay ON pay.company_id=a.company_id AND pay.id=a.payment_id
      WHERE r.company_id=d.company_id AND r.custodian_id=d.membership_id AND NOT EXISTS (
        SELECT 1 FROM public.payment_reversal rev WHERE rev.payment_id=pay.id
      )),0) - coalesce((SELECT sum(h.amount_cents) FROM public.custody_handoff h
      WHERE h.company_id=d.company_id AND h.distributor_id=d.membership_id),0))::bigint
  FROM public.distributor d
  JOIN public.membership m ON m.company_id=d.company_id AND m.id=d.membership_id
  JOIN public.profile p ON p.id=m.user_id
  WHERE d.company_id=target AND erp_private.in_scope(target) AND (
    erp_private.has_role(target, ARRAY['OWNER','ADMIN']) OR (m.active AND m.user_id=erp_private.actor_id())
  )
$$;
REVOKE ALL ON FUNCTION erp_private.custody_balances(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.custody_balances(uuid) TO erp_runtime;

CREATE FUNCTION erp_private.record_custody_handoff(
  request_id uuid, member_id uuid, fund public."FundLocation", total bigint, transfer_time timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE target uuid; available bigint;
DECLARE author uuid := erp_private.actor_id();
BEGIN
  SELECT d.company_id INTO target FROM public.distributor d
  WHERE d.membership_id = member_id AND erp_private.in_scope(d.company_id)
    AND erp_private.has_role(d.company_id,ARRAY['OWNER','ADMIN']) FOR UPDATE;
  IF target IS NULL THEN RAISE EXCEPTION 'Distribuidor no disponible'; END IF;
  IF EXISTS (SELECT 1 FROM public.custody_handoff h WHERE h.id=request_id AND h.company_id=target
     AND h.distributor_id=member_id AND h.destination=fund AND h.amount_cents=total
     AND h.handed_at=transfer_time AND h.created_by=author) THEN RETURN request_id; END IF;
  SELECT b.balance INTO available FROM erp_private.custody_balances(target) b WHERE b.distributor_id=member_id;
  IF total > available THEN RAISE EXCEPTION 'La entrega supera el saldo en custodia'; END IF;
  INSERT INTO public.custody_handoff VALUES(request_id,target,member_id,fund,total,transfer_time,author);
  INSERT INTO public.audit_event(id,company_id,actor_id,action,entity_id,details)
    VALUES(gen_random_uuid(),target,author,'custody.handoff',request_id::text,
     jsonb_build_object('distributorId',member_id,'amountCents',total::text,'destination',fund));
  RETURN request_id;
END $$;
REVOKE ALL ON FUNCTION erp_private.record_custody_handoff(uuid,uuid,public."FundLocation",bigint,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.record_custody_handoff(uuid,uuid,public."FundLocation",bigint,timestamptz) TO erp_runtime;

-- Until the grouped reconciliation workflow is available, ordinary reversals must
-- not invalidate money already received or delivered through a store receipt.
CREATE POLICY protect_store_payment_reversal ON public.payment_reversal AS RESTRICTIVE
FOR INSERT TO erp_runtime WITH CHECK (
  NOT EXISTS (SELECT 1 FROM public.store_receipt_application a
    WHERE a.company_id=payment_reversal.company_id AND a.payment_id=payment_reversal.payment_id)
);
