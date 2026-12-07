BEGIN;
-- AlterTable
ALTER TABLE "expense" ADD COLUMN     "due_date" DATE,
ADD COLUMN     "paid" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "paid_at" TIMESTAMPTZ(3),
ADD COLUMN     "supplier_id" UUID;

-- CreateTable
CREATE TABLE "supplier" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "contact" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "tax_id" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_company_id_active_name_idx" ON "supplier"("company_id", "active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_company_id_id_key" ON "supplier"("company_id", "id");

-- CreateIndex
CREATE INDEX "expense_company_id_supplier_id_idx" ON "expense"("company_id", "supplier_id");

-- CreateIndex
CREATE INDEX "expense_company_id_active_paid_due_date_idx" ON "expense"("company_id", "active", "paid", "due_date");

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_company_id_supplier_id_fkey" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "supplier"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public.supplier ADD CONSTRAINT supplier_name_check CHECK(length(btrim(name)) BETWEEN 1 AND 200);
CREATE UNIQUE INDEX supplier_name_unique ON public.supplier(company_id,lower(btrim(name)));
ALTER TABLE public.expense ADD CONSTRAINT expense_pending_check CHECK (
  paid OR (supplier_id IS NOT NULL AND paid_at IS NULL AND account_id IS NULL AND fund_location IS NULL AND payment_type IS NULL)
);
CREATE TRIGGER freeze_identity BEFORE UPDATE ON public.supplier
  FOR EACH ROW EXECUTE FUNCTION erp_private.freeze_identity();
ALTER TABLE public.supplier ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON public.supplier TO erp_runtime;
CREATE POLICY supplier_read ON public.supplier FOR SELECT TO erp_runtime
  USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE','VIEWER']));
CREATE POLICY supplier_insert ON public.supplier FOR INSERT TO erp_runtime
  WITH CHECK (created_by=erp_private.actor_id() AND erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE']));
CREATE POLICY supplier_update ON public.supplier FOR UPDATE TO erp_runtime
  USING (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE']))
  WITH CHECK (erp_private.in_scope(company_id) AND erp_private.has_role(company_id,ARRAY['OWNER','ADMIN','SALES','FINANCE']));
DO $$ DECLARE api_role text; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON public.supplier FROM %I',api_role);
    END IF;
  END LOOP;
END $$;

-- A pending invoice has no cash movement. Settlement must select a real source,
-- including when the old pending record has no historical account to preserve.
CREATE OR REPLACE FUNCTION erp_private.guard_movement_account() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  a public.financial_account;
BEGIN
  IF TG_TABLE_NAME='expense' THEN
    IF NOT NEW.paid THEN RETURN NEW; END IF;
    IF TG_OP='UPDATE' THEN
      IF NOT OLD.paid AND NEW.account_id IS NULL AND NEW.fund_location IS NULL THEN
        RAISE EXCEPTION 'Payment source required for settlement';
      END IF;
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.company c WHERE c.id = NEW.company_id AND c.slug = 'nueces-delitte') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.fund_location IS NULL OR NEW.account_id IS NOT NULL THEN
        RAISE EXCEPTION 'Fund location required';
      END IF;
    ELSIF NEW.account_id IS DISTINCT FROM OLD.account_id OR
      (OLD.fund_location IS NOT NULL AND NEW.fund_location IS NULL) THEN
      RAISE EXCEPTION 'Invalid fund location correction';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.fund_location IS NOT NULL THEN RAISE EXCEPTION 'Fund location unavailable'; END IF;

  IF TG_OP = 'UPDATE' AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id AND NEW.account_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.account_id IS NULL OR NOT erp_private.account_available(NEW.account_id, NEW.company_id) THEN RAISE EXCEPTION 'Account unavailable'; END IF;
  SELECT * INTO a FROM public.financial_account WHERE id = NEW.account_id;
  IF NOT a.active AND (TG_OP = 'INSERT' OR NEW.account_id IS DISTINCT FROM OLD.account_id) THEN RAISE EXCEPTION 'Account inactive'; END IF;
  IF TG_TABLE_NAME = 'payment' AND a.type = 'CREDIT' THEN RAISE EXCEPTION 'Cannot receive sales into credit card'; END IF;
  RETURN NEW;
END $$;


COMMIT;
