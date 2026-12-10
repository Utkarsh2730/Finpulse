const fs = require('fs');
const path = require('path');

const postgresUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
let kind = 'file';
let pool = null;
let client = null;

if (postgresUrl) {
  kind = 'postgres';
  const pg = require('pg');
  pg.types.setTypeParser(20, function (value) {
    return Number(value);
  });
  pg.types.setTypeParser(1700, function (value) {
    return Number(value);
  });
  pool = new pg.Pool({
    connectionString: postgresUrl,
    max: Number(process.env.DATABASE_POOL_SIZE || 5),
    idleTimeoutMillis: 10000
  });
} else {
  let url = process.env.TURSO_DATABASE_URL;
  let libsql;
  if (url) {
    kind = 'turso';
    libsql = require('@libsql/client/web');
  } else {
    libsql = require('@libsql/client');
    let dataFolder = path.join(__dirname, '..', '..', 'data');
    if (process.env.VERCEL) {
      dataFolder = '/tmp';
    }
    fs.mkdirSync(dataFolder, { recursive: true });
    url = 'file:' + path.join(dataFolder, 'finpulse.db');
  }
  client = libsql.createClient({
    url: url,
    authToken: process.env.TURSO_AUTH_TOKEN,
    timeout: 5000
  });
}

const TABLES_WITHOUT_ID = ['receipts', 'wrong_tries'];

function postgresText(sql) {
  let number = 0;
  return sql.replace(/\?/g, function () {
    number = number + 1;
    return '$' + number;
  });
}

async function query(sql, args) {
  if (pool) {
    const result = await pool.query(postgresText(sql), args || []);
    return result.rows;
  }
  const result = await client.execute({ sql: sql, args: args || [] });
  return result.rows;
}

async function get(sql, args) {
  const rows = await query(sql, args);
  return rows[0];
}

async function all(sql, args) {
  return query(sql, args);
}

async function run(sql, args) {
  if (pool) {
    let text = postgresText(sql);
    const table = sql.match(/^\s*INSERT\s+INTO\s+(\w+)/i);
    const isInsert = table !== null && !TABLES_WITHOUT_ID.includes(table[1]);
    if (isInsert) {
      text = text.trim() + ' RETURNING id';
    }
    const result = await pool.query(text, args || []);
    if (isInsert && result.rows.length > 0) {
      return { lastInsertRowid: Number(result.rows[0].id), changes: result.rowCount };
    }
    return { lastInsertRowid: 0, changes: result.rowCount };
  }
  const result = await client.execute({ sql: sql, args: args || [] });
  return { lastInsertRowid: Number(result.lastInsertRowid), changes: result.rowsAffected };
}

async function inTransaction(companyId, work) {
  if (pool) {
    const connection = await pool.connect();
    const tx = {
      get: async function (sql, args) {
        const result = await connection.query(postgresText(sql), args || []);
        return result.rows[0];
      },
      run: async function (sql, args) {
        const result = await connection.query(postgresText(sql), args || []);
        return { changes: result.rowCount };
      }
    };
    try {
      await connection.query('BEGIN');
      await connection.query('SELECT id FROM companies WHERE id = $1 FOR UPDATE', [companyId]);
      const answer = await work(tx);
      await connection.query('COMMIT');
      return answer;
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }
  }

  const transaction = await client.transaction('write');
  const tx = {
    get: async function (sql, args) {
      const result = await transaction.execute({ sql: sql, args: args || [] });
      return result.rows[0];
    },
    run: async function (sql, args) {
      const result = await transaction.execute({ sql: sql, args: args || [] });
      return { changes: result.rowsAffected };
    }
  };
  try {
    const answer = await work(tx);
    await transaction.commit();
    return answer;
  } catch (error) {
    await transaction.rollback();
    throw error;
  } finally {
    transaction.close();
  }
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS companies (
    id              {ID},
    name            TEXT NOT NULL,
    team_size       TEXT,
    mileage_rate    {REAL} NOT NULL DEFAULT 9,
    category_limits TEXT NOT NULL DEFAULT '{}',
    created_at      TEXT NOT NULL DEFAULT {NOW}
  );

  CREATE TABLE IF NOT EXISTS users (
    id            {ID},
    company_id    INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('employee', 'manager', 'finance', 'admin')),
    is_admin      INTEGER NOT NULL DEFAULT 0,
    title         TEXT,
    manager_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    delegate_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    team_budget   {REAL},
    totp_secret   TEXT,
    totp_on       INTEGER NOT NULL DEFAULT 0,
    totp_last     BIGINT,
    invited       INTEGER NOT NULL DEFAULT 0,
    removed       INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL DEFAULT {NOW}
  );

  CREATE TABLE IF NOT EXISTS claims (
    id              {ID},
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    category        TEXT NOT NULL,
    expense_date    TEXT NOT NULL,
    amount          {REAL} NOT NULL,
    currency        TEXT NOT NULL DEFAULT 'INR',
    original_amount {REAL},
    exchange_rate   {REAL},
    reason          TEXT NOT NULL,
    receipt_name    TEXT,
    receipt_hash    TEXT,
    status          TEXT NOT NULL CHECK (status IN ('draft', 'pending', 'manager_approved', 'approved', 'rejected')),
    review_note     TEXT,
    finance_note    TEXT,
    paid_at         TEXT,
    gst_amount      {REAL},
    gstin           TEXT,
    kilometres      {REAL},
    created_at      TEXT NOT NULL DEFAULT {NOW}
  );

  CREATE TABLE IF NOT EXISTS receipts (
    claim_id INTEGER PRIMARY KEY REFERENCES claims(id) ON DELETE CASCADE,
    data     TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS claim_events (
    id         {ID},
    claim_id   INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action     TEXT NOT NULL,
    note       TEXT,
    created_at TEXT NOT NULL DEFAULT {NOW}
  );

  CREATE TABLE IF NOT EXISTS activity (
    id         {ID},
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action     TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT {NOW}
  );

  CREATE TABLE IF NOT EXISTS tokens (
    id         {ID},
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS emails (
    id         {ID},
    to_address TEXT NOT NULL,
    subject    TEXT NOT NULL,
    body       TEXT NOT NULL,
    sent       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT {NOW}
  );

  CREATE TABLE IF NOT EXISTS wrong_tries (
    try_key   TEXT PRIMARY KEY,
    count     INTEGER NOT NULL,
    first_try BIGINT NOT NULL
  );
`;

const INDEXES = `
  CREATE INDEX IF NOT EXISTS users_company ON users(company_id);
  CREATE INDEX IF NOT EXISTS users_manager ON users(manager_id);
  CREATE INDEX IF NOT EXISTS claims_user_date ON claims(user_id, expense_date);
  CREATE INDEX IF NOT EXISTS claims_user_date_amount ON claims(user_id, expense_date, amount);
  CREATE INDEX IF NOT EXISTS claims_status ON claims(status);
  CREATE INDEX IF NOT EXISTS claims_receipt_hash ON claims(receipt_hash);
  CREATE INDEX IF NOT EXISTS claim_events_claim ON claim_events(claim_id);
  CREATE INDEX IF NOT EXISTS activity_company ON activity(company_id, created_at);
  CREATE INDEX IF NOT EXISTS tokens_user ON tokens(user_id);
  CREATE INDEX IF NOT EXISTS emails_to ON emails(to_address);
`;

async function columnNames(table) {
  const columns = await all('PRAGMA table_info(' + table + ')');
  const names = [];
  for (let i = 0; i < columns.length; i++) {
    names.push(columns[i].name);
  }
  return names;
}

async function addColumn(table, column, type) {
  const names = await columnNames(table);
  if (!names.includes(column)) {
    await run('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + type);
  }
}

async function upgradeOldSqlite() {
  await addColumn('users', 'manager_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await addColumn('users', 'delegate_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await addColumn('users', 'team_budget', 'REAL');
  await addColumn('users', 'totp_secret', 'TEXT');
  await addColumn('users', 'totp_on', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn('users', 'totp_last', 'BIGINT');
  await addColumn('users', 'invited', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn('users', 'removed', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn('companies', 'mileage_rate', 'REAL NOT NULL DEFAULT 9');
  await addColumn('companies', 'category_limits', "TEXT NOT NULL DEFAULT '{}'");
  await addColumn('claims', 'paid_at', 'TEXT');
  await addColumn('claims', 'gst_amount', 'REAL');
  await addColumn('claims', 'gstin', 'TEXT');
  await addColumn('claims', 'kilometres', 'REAL');
  await addColumn('claims', 'original_amount', 'REAL');
  await addColumn('claims', 'exchange_rate', 'REAL');
  await addColumn('claims', 'receipt_hash', 'TEXT');

  const claimColumns = await columnNames('claims');
  if (claimColumns.includes('receipt_data')) {
    await run(`
      INSERT INTO receipts (claim_id, data)
      SELECT id, receipt_data FROM claims
      WHERE receipt_data IS NOT NULL AND receipt_data != '' AND id NOT IN (SELECT claim_id FROM receipts)
    `);
    await run("UPDATE claims SET receipt_data = NULL WHERE receipt_data IS NOT NULL");
  }
}

async function setupSqlite() {
  const schema = SCHEMA
    .replaceAll('{ID}', 'INTEGER PRIMARY KEY AUTOINCREMENT')
    .replaceAll('{REAL}', 'REAL')
    .replaceAll('{NOW}', "(datetime('now'))");
  await client.executeMultiple('PRAGMA foreign_keys = ON;' + schema);
  await upgradeOldSqlite();
  await allowAdminRole();
  await client.executeMultiple(INDEXES);
  await markOldInvites();
}

const OLD_ROLE_CHECK = "CHECK (role IN ('employee', 'manager', 'finance'))";
const NEW_ROLE_CHECK = "CHECK (role IN ('employee', 'manager', 'finance', 'admin'))";

async function allowAdminRole() {
  const table = await get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'");
  if (!table || !table.sql.includes(OLD_ROLE_CHECK)) {
    return;
  }
  const newTable = table.sql
    .replace(/^CREATE TABLE\s+"?users"?/, 'CREATE TABLE users_new')
    .replace(OLD_ROLE_CHECK, NEW_ROLE_CHECK);
  await client.migrate([
    newTable,
    'INSERT INTO users_new SELECT * FROM users',
    'DROP TABLE users',
    'ALTER TABLE users_new RENAME TO users'
  ]);
}

async function setupPostgres() {
  const schema = SCHEMA
    .replaceAll('{ID}', 'SERIAL PRIMARY KEY')
    .replaceAll('{REAL}', 'DOUBLE PRECISION')
    .replaceAll('{NOW}', "(to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS'))");
  const connection = await pool.connect();
  try {
    await connection.query('SELECT pg_advisory_lock(73021)');
    await connection.query(schema + INDEXES);
    await connection.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last BIGINT');
    await connection.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS invited INTEGER NOT NULL DEFAULT 0');
    await connection.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS removed INTEGER NOT NULL DEFAULT 0');
    const check = await connection.query("SELECT pg_get_constraintdef(oid) AS rule FROM pg_constraint WHERE conname = 'users_role_check'");
    if (check.rows.length === 0 || !check.rows[0].rule.includes('admin')) {
      await connection.query('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
      await connection.query("ALTER TABLE users ADD CONSTRAINT users_role_check " + NEW_ROLE_CHECK);
    }
  } finally {
    await connection.query('SELECT pg_advisory_unlock(73021)');
    connection.release();
  }
}

async function markOldInvites() {
  await run(`
    UPDATE users SET invited = 1
    WHERE invited = 0
      AND id IN (SELECT user_id FROM tokens WHERE kind = 'invite')
      AND id NOT IN (SELECT user_id FROM tokens WHERE kind = 'invite' AND used = 1)
  `);
}

async function setup() {
  if (pool) {
    await setupPostgres();
    await markOldInvites();
  } else {
    await setupSqlite();
  }
}

const ready = setup();

module.exports = {
  get: get,
  all: all,
  run: run,
  inTransaction: inTransaction,
  ready: ready,
  kind: kind,
  pool: pool
};
