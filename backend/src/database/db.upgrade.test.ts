import { describe, expect, it } from 'vitest';
import { getDb, setDatabase, type Db } from '@api/database/db';

const wrap = (pg: { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>; exec: (t: string) => Promise<unknown[]> }): Db => ({
  async query(text, params) {
    const r = params?.length ? await pg.query(text, params) : ((await pg.exec(text)).at(-1) as { rows: never[]; affectedRows?: number } | undefined);
    const rows = (r?.rows ?? []) as never[];
    return { rows, rowCount: Math.max(r?.affectedRows ?? 0, rows.length) };
  },
});

describe('schema 24 upgrade', () => {
  it('turns an earlier v23 draft into the current schema, and is repeatable', async () => {
    const { PGlite, types } = await import('@electric-sql/pglite');
    const pg = await PGlite.create({ parsers: { [types.INT8]: Number, [types.NUMERIC]: Number } });
    setDatabase(wrap(pg));
    const db = await getDb(); // fresh database: builds the current schema
    const q = async (sql: string) => (await db.query(sql)).rows;

    // Make it look like the v23 draft: no shadow_reason, a narrower feed type list, no functions, version 23.
    await q(`ALTER TABLE friend_requests DROP COLUMN shadow_reason`);
    await q(`ALTER TABLE feed_events DROP CONSTRAINT feed_events_type_check`);
    await q(`ALTER TABLE feed_events ADD CONSTRAINT feed_events_type_check CHECK (type IN ('lesson', 'streak'))`);
    await q(`DROP FUNCTION friend_add_request(text, text, text, boolean, text, text, bigint, bigint, boolean)`);
    await q(`DROP FUNCTION friend_accept(text, text, bigint, int)`);
    await q(`UPDATE settings SET value = '23' WHERE key = 'schema_version'`);
    await q(`INSERT INTO users (id, display_name, created_at) VALUES ('a', 'A', 1), ('b', 'B', 1)`);

    for (let i = 0; i < 2; i++) {
      // a second round proves the step is idempotent
      setDatabase(wrap(pg));
      await getDb();
      expect(await q(`SELECT value FROM settings WHERE key = 'schema_version'`)).toEqual([{ value: '24' }]);
      expect(await q(`SELECT 1 AS x FROM information_schema.columns WHERE table_name = 'friend_requests' AND column_name = 'shadow_reason'`)).toHaveLength(1);
      for (const type of ['lesson', 'lessons', 'streak', 'level', 'cheered']) {
        await q(`INSERT INTO feed_events (actor, type, day, created_at) VALUES ('a', '${type}', '2026-01-01', 1)`);
      }
      await expect(q(`INSERT INTO feed_events (actor, type, day, created_at) VALUES ('a', 'nope', '2026-01-01', 1)`)).rejects.toThrow();
      expect(await q(`SELECT friend_add_request('r${i}', 'a', 'b', false, NULL, 'search', 1, 99, true) AS r`)).toEqual([{ r: 'ok' }]);
      await expect(
        q(`INSERT INTO friend_requests (id, sender, receiver, shadow_reason, via, created_at, expires_at) VALUES ('x${i}', 'b', 'a', 'junk', 'search', 1, 1)`),
      ).rejects.toThrow();
      expect(await q(`SELECT has_function_privilege('public', 'friend_accept(text, text, bigint, int)', 'execute') AS p`)).toEqual([{ p: false }]);
      await q(`UPDATE settings SET value = '23' WHERE key = 'schema_version'`); // run the step once more
    }
    await pg.close();
  }, 60_000);
});
