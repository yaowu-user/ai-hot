-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Hotspot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "domain" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "tags" TEXT NOT NULL DEFAULT '[]',
    "score" INTEGER NOT NULL DEFAULT 0,
    "credibility" INTEGER NOT NULL DEFAULT 0,
    "sources" INTEGER NOT NULL DEFAULT 1,
    "aiReason" TEXT NOT NULL DEFAULT '',
    "aiChecked" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'verified',
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Hotspot" ("aiChecked", "createdAt", "credibility", "domain", "id", "itemId", "lang", "reason", "score", "source", "sources", "status", "summary", "tags", "title", "url") SELECT "aiChecked", "createdAt", "credibility", "domain", "id", "itemId", "lang", "reason", "score", "source", "sources", "status", "summary", "tags", "title", "url" FROM "Hotspot";
DROP TABLE "Hotspot";
ALTER TABLE "new_Hotspot" RENAME TO "Hotspot";
CREATE INDEX "Hotspot_createdAt_idx" ON "Hotspot"("createdAt");
CREATE INDEX "Hotspot_domain_idx" ON "Hotspot"("domain");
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
    "publishedAt" DATETIME NOT NULL,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Item" ("fetchedAt", "fingerprint", "id", "lang", "publishedAt", "refs", "source", "sourceName", "summary", "title", "url") SELECT "fetchedAt", "fingerprint", "id", "lang", "publishedAt", "refs", "source", "sourceName", "summary", "title", "url" FROM "Item";
DROP TABLE "Item";
ALTER TABLE "new_Item" RENAME TO "Item";
CREATE INDEX "Item_fetchedAt_idx" ON "Item"("fetchedAt");
CREATE INDEX "Item_publishedAt_idx" ON "Item"("publishedAt");
CREATE INDEX "Item_source_idx" ON "Item"("source");
CREATE TABLE "new_Signal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "keywordId" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 60,
    "credibility" INTEGER NOT NULL DEFAULT 0,
    "aiReason" TEXT NOT NULL DEFAULT '',
    "aiChecked" BOOLEAN NOT NULL DEFAULT false,
    "notify" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'verified',
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Signal" ("aiChecked", "createdAt", "domain", "id", "itemId", "keyword", "keywordId", "lang", "notify", "reason", "score", "source", "status", "title", "url") SELECT "aiChecked", "createdAt", "domain", "id", "itemId", "keyword", "keywordId", "lang", "notify", "reason", "score", "source", "status", "title", "url" FROM "Signal";
DROP TABLE "Signal";
ALTER TABLE "new_Signal" RENAME TO "Signal";
CREATE INDEX "Signal_createdAt_idx" ON "Signal"("createdAt");
CREATE INDEX "Signal_keywordId_idx" ON "Signal"("keywordId");
CREATE INDEX "Signal_itemId_idx" ON "Signal"("itemId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
