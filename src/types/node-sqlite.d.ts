// Minimal ambient types for node:sqlite (stable in Node 22.5+/24+), which the
// pinned @types/node@20 doesn't yet ship. Only what src/lib/persistence.ts uses.
declare module "node:sqlite" {
  interface StatementSync {
    run(...params: unknown[]): unknown;
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  }
  export class DatabaseSync {
    constructor(path: string, options?: Record<string, unknown>);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
