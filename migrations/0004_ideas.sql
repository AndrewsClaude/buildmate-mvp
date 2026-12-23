-- 0004: Help Exchange, BuildMate Relay, следы сотрудничества. Применять ТОЛЬКО локально до отдельной команды деплоя.
PRAGMA foreign_keys = ON;

-- Help Exchange: запись помощи одного из трёх типов.
CREATE TABLE IF NOT EXISTS help_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('need', 'offer', 'feedback')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  is_open INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_help_posts_author ON help_posts(author_id, created_at);
CREATE INDEX IF NOT EXISTS idx_help_posts_type ON help_posts(type, id);

CREATE TABLE IF NOT EXISTS help_post_skills (
  post_id INTEGER NOT NULL REFERENCES help_posts(id) ON DELETE CASCADE,
  skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, skill_id)
);

CREATE TABLE IF NOT EXISTS help_responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES help_posts(id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (post_id, author_id)
);
CREATE INDEX IF NOT EXISTS idx_help_responses_post ON help_responses(post_id);

-- Relay: диалог вокруг конкретного повода (заявка, приглашение, отклик помощи).
CREATE TABLE IF NOT EXISTS relay_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('application', 'invitation', 'help')),
  ref_id INTEGER NOT NULL,
  user_a_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kind, ref_id)
);
CREATE INDEX IF NOT EXISTS idx_relay_threads_a ON relay_threads(user_a_id);
CREATE INDEX IF NOT EXISTS idx_relay_threads_b ON relay_threads(user_b_id);

CREATE TABLE IF NOT EXISTS relay_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES relay_threads(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_relay_messages_thread ON relay_messages(thread_id, id);

-- Следы сотрудничества: подтверждение совместной работы без оценок.
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (project_id, author_id, target_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_target ON reviews(target_id, id);
CREATE INDEX IF NOT EXISTS idx_reviews_author ON reviews(author_id, created_at);
