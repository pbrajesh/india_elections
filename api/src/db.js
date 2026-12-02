import pg from 'pg';
import 'dotenv/config';

// Return bigint/numeric as JS numbers (vote and asset totals are well inside 2^53).
pg.types.setTypeParser(20, v => (v === null ? null : Number(v)));
pg.types.setTypeParser(1700, v => (v === null ? null : Number(v)));

const config = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : {}; // falls back to PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD
if (process.env.PGSSL === 'true') config.ssl = { rejectUnauthorized: false };

export const pool = new pg.Pool({ ...config, max: 5 });

export async function query(sql, params = []) {
  const { rows } = await pool.query(sql, params);
  return rows;
}
