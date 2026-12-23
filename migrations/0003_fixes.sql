-- Заявки: разрешаем подать заново после отказа (снимаем UNIQUE на status),
-- но запрещаем две активные заявки на одну позицию (частичный уникальный индекс).
CREATE TABLE project_applications_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  position_id INTEGER NOT NULL REFERENCES project_positions(id) ON DELETE CASCADE,
  applicant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO project_applications_new (id, project_id, position_id, applicant_id, status, created_at, updated_at)
  SELECT id, project_id, position_id, applicant_id, status, created_at, updated_at FROM project_applications;
DROP TABLE project_applications;
ALTER TABLE project_applications_new RENAME TO project_applications;
CREATE UNIQUE INDEX IF NOT EXISTS idx_applications_active
  ON project_applications(position_id, applicant_id) WHERE status IN ('pending', 'accepted_by_owner');
CREATE INDEX IF NOT EXISTS idx_applications_applicant ON project_applications(applicant_id, status);

-- Приглашения: одно активное приглашение на позицию и участника.
CREATE UNIQUE INDEX IF NOT EXISTS idx_invitations_pending
  ON project_invitations(position_id, invitee_id) WHERE status = 'pending';

-- Неудачные попытки входа по коду (защита от перебора): считаем по IP за 10 минут.
CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts(ip, created_at);
