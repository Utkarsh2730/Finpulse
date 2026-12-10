const path = require('path');

const TABLES = ['companies', 'users', 'claims', 'receipts', 'claim_events', 'activity', 'tokens', 'emails'];
const TABLES_WITH_ID = ['companies', 'users', 'claims', 'claim_events', 'activity', 'tokens', 'emails'];

function sourceClient() {
  let libsql;
  let url = process.env.TURSO_DATABASE_URL;
  if (url) {
    libsql = require('@libsql/client/web');
  } else {
    libsql = require('@libsql/client');
    url = 'file:' + path.join(__dirname, '..', '..', 'data', 'finpulse.db');
  }
  console.log('Copying from ' + url.split('?')[0]);
  return libsql.createClient({ url: url, authToken: process.env.TURSO_AUTH_TOKEN });
}

async function sourceRows(source, table) {
  const found = await source.execute({
    sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    args: [table]
  });
  if (found.rows.length === 0) {
    return [];
  }
  const result = await source.execute('SELECT * FROM ' + table);
  return result.rows;
}

async function targetColumns(connection, table) {
  const result = await connection.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = $1
  `, [table]);
  const names = [];
  for (let i = 0; i < result.rows.length; i++) {
    names.push(result.rows[i].column_name);
  }
  return names;
}

async function insertRows(connection, table, rows, skip) {
  if (rows.length === 0) {
    return 0;
  }
  const columns = await targetColumns(connection, table);
  const usable = [];
  for (let i = 0; i < columns.length; i++) {
    if (Object.prototype.hasOwnProperty.call(rows[0], columns[i]) && !skip.includes(columns[i])) {
      usable.push(columns[i]);
    }
  }
  const marks = [];
  for (let i = 0; i < usable.length; i++) {
    marks.push('$' + (i + 1));
  }
  const text = 'INSERT INTO ' + table + ' (' + usable.join(', ') + ') VALUES (' + marks.join(', ') + ')';
  for (let i = 0; i < rows.length; i++) {
    const values = [];
    for (let j = 0; j < usable.length; j++) {
      let value = rows[i][usable[j]];
      if (typeof value === 'bigint') {
        value = Number(value);
      }
      values.push(value);
    }
    await connection.query(text, values);
  }
  return rows.length;
}

async function copy() {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
    console.log('Set DATABASE_URL to the Postgres database to copy into.');
    process.exit(1);
  }
  const source = sourceClient();
  const db = require('./db.js');
  await db.ready;

  const connection = await db.pool.connect();
  try {
    const existing = await connection.query('SELECT COUNT(*) AS total FROM companies');
    if (Number(existing.rows[0].total) > 0) {
      console.log('The Postgres database already has companies in it, so nothing was copied.');
      process.exitCode = 1;
      return;
    }

    await connection.query('BEGIN');
    const counts = {};
    for (let t = 0; t < TABLES.length; t++) {
      const table = TABLES[t];
      let rows = await sourceRows(source, table);
      if (table === 'users') {
        counts.users = await insertRows(connection, 'users', rows, ['manager_id', 'delegate_id']);
        for (let i = 0; i < rows.length; i++) {
          await connection.query('UPDATE users SET manager_id = $1, delegate_id = $2 WHERE id = $3', [rows[i].manager_id || null, rows[i].delegate_id || null, Number(rows[i].id)]);
        }
        continue;
      }
      if (table === 'receipts') {
        const claims = await sourceRows(source, 'claims');
        const fromClaims = [];
        for (let i = 0; i < claims.length; i++) {
          if (claims[i].receipt_data) {
            fromClaims.push({ claim_id: claims[i].id, data: claims[i].receipt_data });
          }
        }
        rows = rows.concat(fromClaims);
      }
      counts[table] = await insertRows(connection, table, rows, []);
    }

    for (let i = 0; i < TABLES_WITH_ID.length; i++) {
      const table = TABLES_WITH_ID[i];
      await connection.query("SELECT setval(pg_get_serial_sequence('" + table + "', 'id'), COALESCE((SELECT MAX(id) FROM " + table + '), 0) + 1, false)');
    }
    await connection.query('COMMIT');
    console.log('Copied:', counts);
  } catch (error) {
    await connection.query('ROLLBACK');
    console.log('Nothing was copied. ' + error.message);
    process.exitCode = 1;
  } finally {
    connection.release();
    await db.pool.end();
  }
}

copy().catch(function (error) {
  console.error('The copy could not start: ' + (error.message || error.code || 'a database could not be reached') + '. Check the database settings in .env and try again.');
  process.exitCode = 1;
});
