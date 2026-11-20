-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Item" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "sourceName" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "fingerprint" TEXT NOT NULL DEFAULT '',
    "refs" TEXT NOT NULL DEFAULT '[]',
    "metrics" TEXT NOT NULL DEFAULT '{}',
    "content" TEXT NOT NULL DEFAULT '',
    "digest" TEXT NOT NULL DEFAULT '',
    "digestAi" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" DATETIME NOT NULL,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Item" ("fetchedAt", "fingerprint", "id", "lang", "metrics", "publishedAt", "refs", "source", "sourceName", "summary", "title", "url") SELECT "fetchedAt", "fingerprint", "id", "lang", "metrics", "publishedAt", "refs", "source", "sourceName", "summary", "title", "url" FROM "Item";
DROP TABLE "Item";
ALTER TABLE "new_Item" RENAME TO "Item";
CREATE INDEX "Item_fetchedAt_idx" ON "Item"("fetchedAt");
CREATE INDEX "Item_publishedAt_idx" ON "Item"("publishedAt");
CREATE INDEX "Item_source_idx" ON "Item"("source");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
