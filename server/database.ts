import { AsyncLocalStorage } from "node:async_hooks";
import { Pool } from "pg";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { resolve } from "node:path";

type Result = { rows: unknown[]; changes: number };
type Executor = {
  transactional: boolean;
  query: (sql: string, values?: unknown[]) => Promise<Result>;
};
type Local = {
  engine: PGlite;
  references: number;
  bookingQueue: Promise<unknown>;
};
const localDatabases = new Map<string, Local>();
export class Database {
  private context = new AsyncLocalStorage<Executor>();
  private pool: Pool | null;
  private local: Local | null;
  private localPath: string;
  private constructor(
    pool: Pool | null,
    local: Local | null,
    localPath: string,
  ) {
    this.pool = pool;
    this.local = local;
    this.localPath = localPath;
  }
  static async open(url: string | null, path: string) {
    if (url) {
      const pool = new Pool({
        connectionString: url,
        max: 5,
        connectionTimeoutMillis: 15000,
        idleTimeoutMillis: 10000,
      });
      pool.on("error", () =>
        process.stderr.write(
          JSON.stringify({ event: "database_idle_connection_closed" }) + "\n",
        ),
      );
      return new Database(pool, null, "");
    }
    const key = resolve(path);
    let local = localDatabases.get(key);
    if (!local) {
      const engine = new PGlite(key);
      local = { engine, references: 0, bookingQueue: Promise.resolve() };
      localDatabases.set(key, local);
    }
    await local.engine.waitReady;
    local.references++;
    return new Database(null, local, key);
  }
  async query(sql: string, values: unknown[] = []): Promise<Result> {
    const context = this.context.getStore();
    if (context) return context.query(sql, values);
    if (this.pool) {
      const result = await this.pool.query(sql, values);
      return { rows: result.rows, changes: result.rowCount ?? 0 };
    }
    if (!this.local) throw Error("Database closed");
    const result = await this.local.engine.query(sql, values);
    return { rows: result.rows, changes: result.affectedRows ?? 0 };
  }
  prepare(sql: string) {
    let index = 0;
    const statement = sql.replaceAll("?", () => `$${++index}`);
    return {
      get: async (...values: unknown[]) =>
        (await this.query(statement, values)).rows[0],
      all: async (...values: unknown[]) =>
        (await this.query(statement, values)).rows,
      run: async (...values: unknown[]) => this.query(statement, values),
    };
  }
  async exec(sql: string) {
    for (const statement of sql
      .split(";")
      .map((x) => x.trim())
      .filter(Boolean))
      await this.query(statement);
  }
  async transaction<T>(run: () => Promise<T>): Promise<T> {
    const existing = this.context.getStore();
    if (existing?.transactional) return run();
    if (existing) {
      await existing.query("BEGIN");
      try {
        const result = await this.context.run(
          { ...existing, transactional: true },
          run,
        );
        await existing.query("COMMIT");
        return result;
      } catch (error) {
        await existing.query("ROLLBACK");
        throw error;
      }
    }
    if (this.pool) {
      const client = await this.pool.connect();
      const executor: Executor = {
        transactional: false,
        query: async (sql, values) => {
          const result = await client.query(sql, values);
          return { rows: result.rows, changes: result.rowCount ?? 0 };
        },
      };
      try {
        await client.query("BEGIN");
        const result = await this.context.run(
          { ...executor, transactional: true },
          run,
        );
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    if (!this.local) throw Error("Database closed");
    return this.local.engine.transaction(async (transaction: Transaction) =>
      this.context.run(
        {
          transactional: true,
          query: async (sql, values) => {
            const result = await transaction.query(sql, values);
            return { rows: result.rows, changes: result.affectedRows ?? 0 };
          },
        },
        run,
      ),
    );
  }
  async bookingLock<T>(run: () => Promise<T>): Promise<T> {
    if (this.pool) {
      const client = await this.pool.connect();
      const executor: Executor = {
        transactional: false,
        query: async (sql, values) => {
          const result = await client.query(sql, values);
          return { rows: result.rows, changes: result.rowCount ?? 0 };
        },
      };
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(618341, 1)");
        const result = await this.context.run(
          { ...executor, transactional: true },
          run,
        );
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    if (!this.local) throw Error("Database closed");
    const result = this.local.bookingQueue.then(() => this.transaction(run));
    this.local.bookingQueue = result.catch(() => undefined);
    return result;
  }
  async close() {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.local) {
      this.local.references--;
      if (!this.local.references) {
        await this.local.engine.close();
        localDatabases.delete(this.localPath);
      }
      this.local = null;
    }
  }
}
