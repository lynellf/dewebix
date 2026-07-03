/** Domain errors for the index store layer. */

export type StoreErrorCode =
  | 'STORE_OPEN'
  | 'STORE_ALREADY_OPEN'
  | 'STORE_QUERY'
  | 'STORE_INSERT'
  | 'STORE_UPDATE'
  | 'STORE_DELETE'
  | 'STORE_CONSTRAINT';

export class StoreError extends Error {
  readonly code: StoreErrorCode;
  readonly causeError?: unknown;

  constructor(code: StoreErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    this.causeError = cause;
    if (cause instanceof Error) {
      this.message = `${message}: ${cause.message}`;
    }
  }
}

export type MigrationErrorCode =
  | 'MIGRATION_NOT_FOUND'
  | 'MIGRATION_RUN_FAILED'
  | 'MIGRATION_ALREADY_APPLIED'
  | 'MIGRATION_APPLIED_MISMATCH'
  | 'MIGRATION_INIT_FAILED';

export class MigrationError extends Error {
  readonly code: MigrationErrorCode;
  readonly migrationId?: string;

  constructor(code: MigrationErrorCode, message: string, migrationId?: string) {
    super(message);
    this.name = 'MigrationError';
    this.code = code;
    this.migrationId = migrationId;
  }
}

export type HashCacheErrorCode =
  | 'HASH_CACHE_READ'
  | 'HASH_CACHE_WRITE'
  | 'HASH_CACHE_CORRUPT'
  | 'HASH_CACHE_MISSING';

export class HashCacheError extends Error {
  readonly code: HashCacheErrorCode;

  constructor(code: HashCacheErrorCode, message: string) {
    super(message);
    this.name = 'HashCacheError';
    this.code = code;
  }
}
