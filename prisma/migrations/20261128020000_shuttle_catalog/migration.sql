BEGIN;
-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleCatalogItem" (
    "side" "Platform" NOT NULL,
    "key" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "ShuttleCatalogItem_pkey" PRIMARY KEY ("side","key")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleCatalogRun" (
    "side" "Platform" NOT NULL,
    "startedAt" TIMESTAMP(3),
    "importedAt" TIMESTAMP(3),
    "lease" TEXT,
    "message" TEXT,

    CONSTRAINT "ShuttleCatalogRun_pkey" PRIMARY KEY ("side")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleUnlink" (
    "workspace" TEXT NOT NULL,
    "shopifyKey" TEXT NOT NULL,

    CONSTRAINT "ShuttleUnlink_pkey" PRIMARY KEY ("workspace","shopifyKey")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleTransfer" (
    "id" TEXT NOT NULL,
    "workspace" TEXT NOT NULL,
    "side" "Platform" NOT NULL,
    "key" TEXT NOT NULL,
    "sourceVersion" INTEGER NOT NULL,
    "changes" JSONB NOT NULL,
    "resultKey" TEXT,
    "appliedAt" TIMESTAMP(3),

    CONSTRAINT "ShuttleTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleSale" (
    "workspace" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "side" "Platform" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "targetKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "variant" TEXT,
    "quantity" INTEGER NOT NULL,
    "stock" INTEGER,
    "variantStock" INTEGER,
    "bundle" BOOLEAN NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "ShuttleSale_pkey" PRIMARY KEY ("workspace","id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleSalePoll" (
    "id" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "lease" TEXT,
    "message" TEXT,

    CONSTRAINT "ShuttleSalePoll_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ShuttleTransfer_workspace_side_key_idx" ON "ShuttleTransfer"("workspace", "side", "key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ShuttleSale_workspace_occurredAt_idx" ON "ShuttleSale"("workspace", "occurredAt");
COMMIT;
