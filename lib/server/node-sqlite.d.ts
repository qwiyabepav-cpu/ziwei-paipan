declare module 'node:sqlite' {
  export type SQLInputValue = null | number | bigint | string | ArrayBufferView;
  export type SQLOutputValue = null | number | bigint | string | Uint8Array;

  export interface StatementResultingChanges {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  }

  export interface DatabaseSyncOptions {
    open?: boolean;
    readOnly?: boolean;
    enableForeignKeys?: boolean;
    enableDoubleQuotedStringLiterals?: boolean;
    allowExtension?: boolean;
    timeout?: number;
    readBigInts?: boolean;
    returnArrays?: boolean;
    allowBareNamedParameters?: boolean;
    allowUnknownNamedParameters?: boolean;
    defensive?: boolean;
  }

  export interface StatementColumnMetadata {
    column: string | null;
    database: string | null;
    name: string;
    table: string | null;
    type: string | null;
  }

  export type SQLNamedParameters = Record<string, SQLInputValue>;

  export class StatementSync {
    readonly sourceSQL: string;
    readonly expandedSQL: string;

    all<T = Record<string, SQLOutputValue>>(
      ...params: SQLInputValue[] | [SQLNamedParameters, ...SQLInputValue[]]
    ): T[];
    get<T = Record<string, SQLOutputValue>>(
      ...params: SQLInputValue[] | [SQLNamedParameters, ...SQLInputValue[]]
    ): T | undefined;
    iterate<T = Record<string, SQLOutputValue>>(
      ...params: SQLInputValue[] | [SQLNamedParameters, ...SQLInputValue[]]
    ): IterableIterator<T>;
    run(
      ...params: SQLInputValue[] | [SQLNamedParameters, ...SQLInputValue[]]
    ): StatementResultingChanges;
    columns(): StatementColumnMetadata[];
    setAllowBareNamedParameters(enabled: boolean): void;
    setAllowUnknownNamedParameters(enabled: boolean): void;
    setReadBigInts(enabled: boolean): void;
    setReturnArrays(enabled: boolean): void;
    close(): void;
  }

  export class DatabaseSync {
    readonly isOpen: boolean;
    readonly isTransaction: boolean;

    constructor(location: string, options?: DatabaseSyncOptions);
    open(): void;
    close(): void;
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    location(dbName?: string): string | null;
    enableLoadExtension(allow: boolean): void;
    enableDefensive(active: boolean): void;
    loadExtension(path: string, entryPoint?: string): void;
    serialize(dbName?: string): Uint8Array;
    deserialize(buffer: ArrayBufferView, dbName?: string): void;
  }

  export const constants: Record<string, number>;
}
