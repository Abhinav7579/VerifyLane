CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK(role IN ('vendor','reviewer')), password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE vendors (id TEXT PRIMARY KEY, identity TEXT NOT NULL UNIQUE, legal_name TEXT NOT NULL, canonical_case TEXT NOT NULL UNIQUE, canonical_bank TEXT NOT NULL, approved_version INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE cases (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), version INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0, draft TEXT NOT NULL, current_evaluation TEXT, vendor_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE versions (case_id TEXT NOT NULL REFERENCES cases(id), version INTEGER NOT NULL, fields TEXT NOT NULL, rule_set TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(case_id,version));
CREATE TABLE documents (id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id), owner TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, original_name TEXT NOT NULL, media_type TEXT NOT NULL, byte_length INTEGER NOT NULL, hash TEXT NOT NULL, storage_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE version_documents (case_id TEXT NOT NULL, version INTEGER NOT NULL, document_id TEXT NOT NULL REFERENCES documents(id), FOREIGN KEY(case_id,version) REFERENCES versions(case_id,version), PRIMARY KEY(case_id,version,document_id));
CREATE TABLE evidence (id TEXT PRIMARY KEY, case_id TEXT NOT NULL, version INTEGER NOT NULL, document_id TEXT NOT NULL, reviewer TEXT NOT NULL REFERENCES users(id), state TEXT NOT NULL, payload TEXT NOT NULL, supersedes TEXT REFERENCES evidence(id), created_at TEXT NOT NULL, FOREIGN KEY(case_id,version,document_id) REFERENCES version_documents(case_id,version,document_id));
CREATE TABLE actions (id TEXT PRIMARY KEY, case_id TEXT NOT NULL, version INTEGER NOT NULL, actor TEXT NOT NULL REFERENCES users(id), type TEXT NOT NULL, binding TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY(case_id,version) REFERENCES versions(case_id,version));
CREATE TABLE registry (identity TEXT PRIMARY KEY, state TEXT NOT NULL, legal_name TEXT, revision INTEGER NOT NULL DEFAULT 1);
CREATE TABLE registry_observations (id TEXT PRIMARY KEY, case_id TEXT NOT NULL, version INTEGER NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY(case_id,version) REFERENCES versions(case_id,version));
CREATE TABLE evaluations (id TEXT PRIMARY KEY, case_id TEXT NOT NULL, version INTEGER NOT NULL, revision INTEGER NOT NULL, fingerprint TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(case_id,version,fingerprint), FOREIGN KEY(case_id,version) REFERENCES versions(case_id,version));
CREATE TABLE decisions (id TEXT PRIMARY KEY, case_id TEXT NOT NULL, version INTEGER NOT NULL, evaluation_id TEXT NOT NULL REFERENCES evaluations(id), state TEXT NOT NULL, fingerprint TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(case_id,version,fingerprint), FOREIGN KEY(case_id,version) REFERENCES versions(case_id,version));
CREATE TABLE notifications (id TEXT PRIMARY KEY, case_id TEXT NOT NULL, version INTEGER NOT NULL, fingerprint TEXT NOT NULL UNIQUE, message TEXT NOT NULL, channel TEXT NOT NULL, delivery_state TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY(case_id,version) REFERENCES versions(case_id,version));
CREATE TABLE audit (id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id), version INTEGER NOT NULL, actor_id TEXT NOT NULL, actor_role TEXT NOT NULL, event TEXT NOT NULL, summary TEXT NOT NULL, evidence_ids TEXT NOT NULL, is_public INTEGER NOT NULL, rule_set TEXT, created_at TEXT NOT NULL);
CREATE TABLE idempotency (scope TEXT NOT NULL, key TEXT NOT NULL, fingerprint TEXT NOT NULL, response TEXT NOT NULL, PRIMARY KEY(scope,key));
CREATE INDEX idx_bank ON vendors(canonical_bank);
CREATE INDEX idx_cases_owner ON cases(owner);
CREATE INDEX idx_evidence_current ON evidence(case_id,version,document_id);
CREATE TABLE automatic_evidence (
  case_id TEXT NOT NULL, version INTEGER NOT NULL, document_id TEXT NOT NULL,
  payload TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(case_id,version,document_id),
  FOREIGN KEY(case_id,version,document_id) REFERENCES version_documents(case_id,version,document_id)
);
ALTER TABLE vendors ADD FOREIGN KEY (canonical_case) REFERENCES cases(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE cases ADD FOREIGN KEY (current_evaluation) REFERENCES evaluations(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE cases ADD FOREIGN KEY (vendor_id) REFERENCES vendors(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE decisions ADD COLUMN rowid bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE version_documents ADD COLUMN rowid bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE evidence ADD COLUMN rowid bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE documents ADD COLUMN rowid bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE notifications ADD COLUMN rowid bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE audit ADD COLUMN rowid bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE actions ADD COLUMN rowid bigint GENERATED ALWAYS AS IDENTITY;
