/**
 * Shared type shapes for the index store.
 * These mirror the SQLite schema in sql/0001-init.sql.
 */

/** A source file that has been scanned. */
export interface FileRecord {
  id: number;
  path: string;
  hash: string;
  lang: string;
  loc: number;
  scannedAt: string; // ISO-8601
}

/** Input for inserting a file row. */
export interface FileInsert {
  path: string;
  hash: string;
  lang: string;
  loc: number;
  scannedAt: string;
}

/** Kinds of entities discovered during scanning. */
export type EntityKind =
  | 'view'
  | 'widget_id'
  | 'collection'
  | 'style_rule'
  | 'event_handler'
  | 'jet_view';

/** A discovered entity within a file. */
export interface EntityRecord {
  id: number;
  kind: EntityKind;
  name: string;
  fileId: number;
  spanStart: number;
  spanEnd: number;
  dataJson: string; // serialized JSON object
}

/** Input for inserting an entity row. */
export interface EntityInsert {
  kind: EntityKind;
  name: string;
  fileId: number;
  spanStart: number;
  spanEnd: number;
  dataJson?: string;
}

/** Kinds of relations between entities. */
export type RelationKind = 'defines' | 'references' | 'contains';

/** A relation between two entities (or a file-scoped relation). */
export interface RelationRecord {
  id: number;
  srcEntity: number | null;
  dstEntity: number | null;
  kind: RelationKind;
  fileId: number | null;
  spanStart: number;
  spanEnd: number;
  dataJson: string;
}

/** Input for inserting a relation row. */
export interface RelationInsert {
  srcEntity?: number | null;
  dstEntity?: number | null;
  kind: RelationKind;
  fileId?: number | null;
  spanStart: number;
  spanEnd: number;
  dataJson?: string;
}

/** Confidence level for a finding. */
export type Confidence = 'low' | 'medium' | 'high';

/** A rule finding within a file. */
export interface FindingRecord {
  findingId: string; // stable hash
  rule: string;
  fileId: number;
  spanStart: number;
  spanEnd: number;
  entityId: number | null;
  risk: number;
  confidence: Confidence;
  dataJson: string;
  snippet: string;
}

/** Input for inserting a finding row. */
export interface FindingInsert {
  findingId: string;
  rule: string;
  fileId: number;
  spanStart: number;
  spanEnd: number;
  entityId?: number | null;
  risk?: number;
  confidence: Confidence;
  dataJson?: string;
  snippet?: string;
}

/** A key/value pair in the meta table. */
export interface MetaRecord {
  key: string;
  value: string;
}

/** Parsed applied migrations list. */
export interface AppliedMigrations {
  migrations: string[];
}
