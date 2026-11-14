-- Existing expenses have no recorded payment type.
ALTER TABLE "expense" ADD COLUMN "payment_type" TEXT;
