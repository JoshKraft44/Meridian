BEGIN;
CREATE TABLE IF NOT EXISTS "ShuttleIgnoredListing" (
  "workspace" TEXT NOT NULL,
  "side" "Platform" NOT NULL,
  "key" TEXT NOT NULL,
  "ignoredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShuttleIgnoredListing_pkey" PRIMARY KEY ("workspace", "side", "key")
);
COMMIT;
