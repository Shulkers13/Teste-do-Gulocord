-- Simplified schema for pg-mem local tests (no inline constraints).
CREATE TABLE IF NOT EXISTS users (
  id TEXT, name TEXT, name_lower TEXT, salt TEXT, hash TEXT,
  color TEXT, avatar TEXT, is_admin BOOLEAN, created_at BIGINT
);
CREATE TABLE IF NOT EXISTS channels (
  id TEXT, name TEXT, type TEXT, password TEXT, position INTEGER
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT, channel TEXT, author TEXT, content TEXT,
  attachment JSONB, reactions JSONB, created_at BIGINT
);
