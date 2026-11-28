BEGIN;
CREATE TABLE IF NOT EXISTS "ShuttleEtsyCheck" (
  "id" TEXT PRIMARY KEY,
  "connectedAt" TIMESTAMP(3) NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL,
  "report" TEXT[] NOT NULL
);
COMMIT;
