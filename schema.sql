CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY,
  url TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  source TEXT,
  published INTEGER NOT NULL,
  added INTEGER NOT NULL,
  topic TEXT NOT NULL DEFAULT 'other'
);
CREATE INDEX IF NOT EXISTS news_pub ON news (published DESC);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  region TEXT,
  place TEXT NOT NULL,
  lat REAL,            -- rounded to ~1 km on purpose
  lon REAL,
  kind TEXT NOT NULL,  -- river, forest, farmland, near_school, other
  body TEXT NOT NULL,
  media TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',  -- pending, live, rejected
  seen INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS reports_status ON reports (status, created DESC);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY,
  report_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  name TEXT,
  body TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS comments_report ON comments (report_id, created);

CREATE TABLE IF NOT EXISTS seen (
  report_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  PRIMARY KEY (report_id, ip_hash)
);
