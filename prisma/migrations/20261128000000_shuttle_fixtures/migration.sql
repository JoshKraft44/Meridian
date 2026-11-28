BEGIN;
-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleFixture" (
    "workspace" TEXT NOT NULL,
    "side" "Platform" NOT NULL,
    "key" TEXT NOT NULL,
    "fields" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShuttleFixture_pkey" PRIMARY KEY ("workspace","side","key")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleMatch" (
    "workspace" TEXT NOT NULL,
    "shopifyKey" TEXT NOT NULL,
    "etsyKey" TEXT NOT NULL,

    CONSTRAINT "ShuttleMatch_pkey" PRIMARY KEY ("workspace","shopifyKey")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttlePreview" (
    "id" TEXT NOT NULL,
    "workspace" TEXT NOT NULL,
    "shopifyKey" TEXT NOT NULL,
    "etsyKey" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "sourceVersion" INTEGER NOT NULL,
    "targetVersion" INTEGER NOT NULL,
    "changes" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),

    CONSTRAINT "ShuttlePreview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleDeployment" (
    "id" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShuttleDeployment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShuttleEtsyConnection" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShuttleEtsyConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ShuttleMatch_workspace_etsyKey_key" ON "ShuttleMatch"("workspace", "etsyKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ShuttlePreview_workspace_appliedAt_idx" ON "ShuttlePreview"("workspace", "appliedAt");


COMMIT;
