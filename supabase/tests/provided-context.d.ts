/** Values the database test global setup provides to tests via `inject()`. */
declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}
export {};
