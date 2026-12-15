import postgres from "postgres";

let pool: ReturnType<typeof postgres> | undefined;
let ready: Promise<void> | undefined;

async function initialize(sql: ReturnType<typeof postgres>) {
  await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(74630183)`;
    await tx`CREATE TABLE IF NOT EXISTS teacher_sessions (
      hash text PRIMARY KEY, subject text NOT NULL, email text NOT NULL, expires bigint NOT NULL
    )`;
    await tx`CREATE TABLE IF NOT EXISTS games (
      id text PRIMARY KEY, owner_id text NOT NULL, pin_hash text NOT NULL, state text NOT NULL,
      revision integer NOT NULL, created_at bigint NOT NULL, hidden boolean NOT NULL DEFAULT false
    )`;
    await tx`CREATE INDEX IF NOT EXISTS games_owner ON games(owner_id, created_at DESC)`;
    await tx`CREATE TABLE IF NOT EXISTS assets (
      key text PRIMARY KEY, bytes bytea NOT NULL, content_type text, format text
    )`;
    await tx`CREATE TABLE IF NOT EXISTS ar_trials (
      id text PRIMARY KEY, admin_hash text NOT NULL, label text NOT NULL, teams text NOT NULL,
      winner text, claimed_at bigint, created_at bigint NOT NULL
    )`;
  });
}

export async function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw Error("DATABASE_URL missing");
  const sql = pool ??= postgres(url, { max: 3, prepare: false, idle_timeout: 15, connect_timeout: 10 });
  await (ready ??= initialize(sql).catch(e => { ready = undefined; throw e; }));
  return sql;
}
