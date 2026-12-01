// D1 on bun:sqlite, for tests: the same SQL, run on an in-memory database with the real migrations.
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Db, Stmt } from "./store";

class SqliteStmt implements Stmt {
  constructor(private db: Database, private sql: string, private values: unknown[] = []) {}
  bind(...values: unknown[]): Stmt { return new SqliteStmt(this.db, this.sql, values); }
  private q() { return this.db.query(this.sql); }
  async all<T>() { return { results: this.q().all(...(this.values as never[])) as T[] }; }
  async first<T>() { return (this.q().get(...(this.values as never[])) as T | null) ?? null; }
  async run() { return this.q().run(...(this.values as never[])); }
}

export function testDb(): Db {
  const db = new Database(":memory:");
  const dir = join(import.meta.dir, "..", "migrations");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(join(dir, f), "utf8"));
  return {
    prepare: (sql) => new SqliteStmt(db, sql),
    batch: async (stmts) => db.transaction(() => stmts.map((s) => (s as SqliteStmt).run()))() as unknown as unknown[],
  };
}
