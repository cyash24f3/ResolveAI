CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(
 id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces,
 name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('agent','reviewer')));
CREATE TABLE IF NOT EXISTS sessions(
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tickets(
 id INTEGER PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces,
 subject TEXT NOT NULL, customer TEXT NOT NULL, email TEXT NOT NULL, received TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages(
 id INTEGER PRIMARY KEY, ticket INTEGER NOT NULL REFERENCES tickets, body TEXT NOT NULL, sent TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS articles(
 id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces, active INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS versions(
 article TEXT NOT NULL REFERENCES articles, number INTEGER NOT NULL, title TEXT NOT NULL,
 digest TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(article,number));
CREATE TABLE IF NOT EXISTS passages(
 id INTEGER PRIMARY KEY, article TEXT NOT NULL, version INTEGER NOT NULL, section TEXT NOT NULL,
 page INTEGER, body TEXT NOT NULL, FOREIGN KEY(article,version) REFERENCES versions);
CREATE VIRTUAL TABLE IF NOT EXISTS keywords_cedar USING fts5(title,section,body,tokenize='porter unicode61');
CREATE VIRTUAL TABLE IF NOT EXISTS keywords_harbor USING fts5(title,section,body,tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS drafts(
 id INTEGER PRIMARY KEY, ticket INTEGER NOT NULL REFERENCES tickets, author TEXT NOT NULL REFERENCES users,
 answer TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','abstained','superseded')),
 retrieval TEXT NOT NULL, generation TEXT NOT NULL, reason TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS citations(
 draft INTEGER NOT NULL REFERENCES drafts, passage INTEGER NOT NULL REFERENCES passages,
 rank INTEGER NOT NULL, score REAL NOT NULL, cited INTEGER NOT NULL,
 PRIMARY KEY(draft,passage));
CREATE TABLE IF NOT EXISTS reviews(
 id INTEGER PRIMARY KEY, draft INTEGER UNIQUE NOT NULL REFERENCES drafts,
 reviewer TEXT NOT NULL REFERENCES users, decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
 note TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS ticket_drafts ON drafts(ticket,id);
CREATE INDEX IF NOT EXISTS article_chunks ON passages(article,version);
