import * as SQLite from "expo-sqlite";

let handle: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb() {
  handle ??= (async () => {
    const db = await SQLite.openDatabaseAsync("hydroid.db");
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 10000;
      CREATE TABLE IF NOT EXISTS apps (
        source TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, summary TEXT, author TEXT,
        category TEXT, added INTEGER, updated INTEGER, generation INTEGER, json TEXT NOT NULL,
        PRIMARY KEY (source, id)
      );
      CREATE INDEX IF NOT EXISTS apps_id ON apps (id);
      CREATE INDEX IF NOT EXISTS apps_updated ON apps (updated DESC);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    return db;
  })();
  return handle;
}

export async function readKv<T>(key: string, fallback: T): Promise<T> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM kv WHERE key = ?", key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export async function writeKv(key: string, value: unknown) {
  const db = await getDb();
  await db.runAsync("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)", key, JSON.stringify(value));
}
