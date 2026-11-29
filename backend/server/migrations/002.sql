CREATE TABLE automatic_evidence (
  case_id TEXT NOT NULL, version INTEGER NOT NULL, document_id TEXT NOT NULL,
  payload TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(case_id,version,document_id),
  FOREIGN KEY(case_id,version,document_id) REFERENCES version_documents(case_id,version,document_id)
);
