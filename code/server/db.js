const fs = require('fs');
const path = require('path');

let url = process.env.TURSO_DATABASE_URL;
let libsql;
let kind = 'turso';

if (url) {
  libsql = require('@libsql/client/web');
} else {
  kind = 'file';
  libsql = require('@libsql/client');
  let dataFolder = path.join(__dirname, '..', '..', 'data');
  if (process.env.VERCEL) {
    dataFolder = '/tmp';
  }
  fs.mkdirSync(dataFolder, { recursive: true });
  url = 'file:' + path.join(dataFolder, 'finpulse.db');
}

const client = libsql.createClient({
  url: url,
  authToken: process.env.TURSO_AUTH_TOKEN
});

async function get(sql, args) {
  const result = await client.execute({ sql: sql, args: args || [] });
  return result.rows[0];
}

async function all(sql, args) {
  const result = await client.execute({ sql: sql, args: args || [] });
  return result.rows;
}

async function run(sql, args) {
  const result = await client.execute({ sql: sql, args: args || [] });
  return { lastInsertRowid: Number(result.lastInsertRowid) };
}

async function setup() {
  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS companies (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      team_size  TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id    INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name          TEXT NOT NULL,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('employee', 'manager', 'finance')),
      is_admin      INTEGER NOT NULL DEFAULT 0,
      title         TEXT,
      manager_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS claims (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title        TEXT NOT NULL,
      category     TEXT NOT NULL,
      expense_date TEXT NOT NULL,
      amount       REAL NOT NULL,
      currency     TEXT NOT NULL DEFAULT 'INR',
      reason       TEXT NOT NULL,
      receipt_name TEXT,
      receipt_data TEXT,
      status       TEXT NOT NULL CHECK (status IN ('draft', 'pending', 'manager_approved', 'approved', 'rejected')),
      review_note  TEXT,
      finance_note TEXT,
      created_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const userColumns = await all('PRAGMA table_info(users)');
  let hasManagerColumn = false;
  for (let i = 0; i < userColumns.length; i++) {
    if (userColumns[i].name === 'manager_id') {
      hasManagerColumn = true;
    }
  }
  if (!hasManagerColumn) {
    await run('ALTER TABLE users ADD COLUMN manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
  }
}

const ready = setup();

module.exports = {
  get: get,
  all: all,
  run: run,
  ready: ready,
  kind: kind
};
