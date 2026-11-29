BEGIN;
CREATE TABLE IF NOT EXISTS "ShuttleQuickEdit" (
  "workspace" TEXT NOT NULL,
  "item" TEXT NOT NULL,
  "revision" TEXT NOT NULL,
  "changes" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShuttleQuickEdit_pkey" PRIMARY KEY ("workspace", "item")
);
COMMIT;
