CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED');
CREATE TYPE "DeliveryMethod" AS ENUM ('HOME', 'LA_42', 'VERTICE');
ALTER TABLE "sales_order"
  ADD COLUMN "delivery_status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "delivery_method" "DeliveryMethod",
  ADD COLUMN "delivery_address" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "delivery_date" DATE;
