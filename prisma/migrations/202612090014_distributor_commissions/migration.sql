CREATE TABLE public.distributor_commission_payment (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  distributor_id uuid NOT NULL,
  expense_id uuid NOT NULL UNIQUE,
  FOREIGN KEY (company_id,distributor_id) REFERENCES public.distributor(company_id,membership_id),
  FOREIGN KEY (company_id,expense_id) REFERENCES public.expense(company_id,id)
);
ALTER TABLE public.distributor_commission_payment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.distributor_commission_payment FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.distributor_commission_payment FROM PUBLIC;
GRANT SELECT ON public.distributor_commission_payment TO erp_runtime;
CREATE POLICY commission_payment_read ON public.distributor_commission_payment FOR SELECT TO erp_runtime
USING (erp_private.in_scope(company_id) AND EXISTS (SELECT 1 FROM public.distributor d
  WHERE d.company_id=distributor_commission_payment.company_id AND d.membership_id=distributor_id));

CREATE POLICY protect_commission_expense ON public.expense AS RESTRICTIVE FOR UPDATE TO erp_runtime
USING (NOT EXISTS (SELECT 1 FROM public.distributor_commission_payment p
  WHERE p.company_id=expense.company_id AND p.expense_id=expense.id));

CREATE FUNCTION erp_private.distributor_commission_balances(target uuid)
RETURNS TABLE(distributor_id uuid, name text, generated bigint, adjustments bigint, paid bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.membership_id,p.name,coalesce(sales.generated,0)::bigint,coalesce(sales.adjustments,0)::bigint,
    coalesce((SELECT sum(e.amount_cents)
      FROM public.distributor_commission_payment c JOIN public.expense e ON e.company_id=c.company_id AND e.id=c.expense_id
      WHERE c.company_id=d.company_id AND c.distributor_id=d.membership_id AND e.active AND e.paid),0)::bigint
  FROM public.distributor d
  JOIN public.membership m ON m.company_id=d.company_id AND m.id=d.membership_id
  JOIN public.profile p ON p.id=m.user_id
  LEFT JOIN LATERAL (
    SELECT sum(round(cash.collected * s.commission_basis_points / 10000)) AS generated,
      sum(round(cash.collected * s.commission_basis_points / 10000)
          - round(greatest(0,cash.collected-returns.amount) * s.commission_basis_points / 10000)) AS adjustments
    FROM public.consignment_sale s
    CROSS JOIN LATERAL (SELECT coalesce(sum(pay.amount_cents),0) AS collected FROM public.payment pay
      WHERE pay.company_id=s.company_id AND pay.order_id=s.order_id AND NOT EXISTS (
        SELECT 1 FROM public.payment_reversal r WHERE r.payment_id=pay.id
      )) cash
    CROSS JOIN LATERAL (SELECT coalesce(sum(r.refund_cents+r.credit_cents),0) AS amount
      FROM public.store_sale_return r WHERE r.company_id=s.company_id AND r.order_id=s.order_id) returns
    WHERE s.company_id=d.company_id AND s.distributor_id=d.membership_id
  ) sales ON true
  WHERE d.company_id=target AND erp_private.in_scope(target) AND (
    erp_private.has_role(target,ARRAY['OWNER','ADMIN']) OR (m.active AND m.user_id=erp_private.actor_id())
  )
$$;
REVOKE ALL ON FUNCTION erp_private.distributor_commission_balances(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.distributor_commission_balances(uuid) TO erp_runtime;

CREATE FUNCTION erp_private.pay_distributor_commission(
  request_id uuid, member_id uuid, total bigint, payment_time timestamptz, source public."FundLocation"
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE target uuid;
DECLARE available bigint;
DECLARE distributor_name text;
DECLARE author uuid := erp_private.actor_id();
BEGIN
  SELECT d.company_id INTO target FROM public.distributor d JOIN public.company c ON c.id=d.company_id
    WHERE d.membership_id=member_id AND erp_private.in_scope(d.company_id) AND c.slug='nueces-delitte'
      AND erp_private.has_role(d.company_id,ARRAY['OWNER','ADMIN']) FOR UPDATE OF d;
  IF NOT FOUND THEN RAISE EXCEPTION 'Distribuidor no disponible'; END IF;
  IF total IS NULL OR total NOT BETWEEN 1 AND 9000000000000 OR payment_time IS NULL OR source IS NULL
     OR source='DISTRIBUTOR_CUSTODY' THEN RAISE EXCEPTION 'Datos de liquidación inválidos'; END IF;
  IF EXISTS (SELECT 1 FROM public.distributor_commission_payment c JOIN public.expense e
      ON e.company_id=c.company_id AND e.id=c.expense_id WHERE c.id=request_id AND c.company_id=target
      AND c.distributor_id=member_id AND e.created_by=author AND e.amount_cents=total
      AND e.fund_location=source AND e.spent_at=payment_time) THEN RETURN request_id; END IF;

  SELECT b.name,b.generated-b.adjustments-b.paid INTO distributor_name,available
    FROM erp_private.distributor_commission_balances(target) b WHERE b.distributor_id=member_id;
  IF total > available THEN RAISE EXCEPTION 'El pago supera la comisión pendiente'; END IF;

  INSERT INTO public.expense(id,company_id,concept,category,amount_cents,spent_at,responsible,fund_location,created_by,paid_at)
    VALUES(request_id,target,'Comisión de distribuidor · ' || distributor_name,'Comisiones',total,
      payment_time,distributor_name,source,author,payment_time);
  INSERT INTO public.distributor_commission_payment VALUES(request_id,target,member_id,request_id);
  INSERT INTO public.audit_event(id,company_id,actor_id,action,entity_id,details)
    VALUES(gen_random_uuid(),target,author,'distributor_commission.paid',request_id::text,
      jsonb_build_object('distributorId',member_id,'expenseId',request_id,'amountCents',total::text));
  RETURN request_id;
END $$;
REVOKE ALL ON FUNCTION erp_private.pay_distributor_commission(uuid,uuid,bigint,timestamptz,public."FundLocation") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.pay_distributor_commission(uuid,uuid,bigint,timestamptz,public."FundLocation") TO erp_runtime;
