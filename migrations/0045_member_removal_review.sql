CREATE TABLE member_removal_review_rounds (
  id TEXT PRIMARY KEY,
  archive_id TEXT NOT NULL REFERENCES archives(id),
  number INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  task_id TEXT UNIQUE REFERENCES work_tasks(id),
  UNIQUE(archive_id, number)
);

CREATE TABLE member_removal_review_proposals (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES member_removal_review_rounds(id),
  member_archive_id TEXT NOT NULL REFERENCES archives(id),
  account_id TEXT NOT NULL REFERENCES members(id),
  observation_id TEXT NOT NULL,
  content_version INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(round_id, member_archive_id),
  FOREIGN KEY(observation_id, content_version) REFERENCES observation_versions(observation_id, version)
);
