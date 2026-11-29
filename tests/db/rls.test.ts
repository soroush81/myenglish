import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

const USER_TABLES = [
  "learning_sessions", "session_activities", "conversation_turns", "session_feedback", "mistakes",
  "vocabulary", "review_schedule", "skill_assessments", "daily_progress", "learning_goals",
  "listening_exercises", "pronunciation_attempts", "learning_memory", "usage_logs",
];

let db: PGlite;
let aliceSession: string;

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, ALICE, { timezone: "Europe/Amsterdam", display_name: "Alice" });
  await createUser(db, BOB);
  aliceSession = await asUser(db, ALICE, async () => {
    const r = await db.query<{ id: string }>(
      "insert into learning_sessions (user_id, session_date, status) values ($1, '2026-11-29', 'active') returning id",
      [ALICE],
    );
    const id = r.rows[0].id;
    await db.query(
      "insert into conversation_turns (session_id, user_id, turn_index, speaker, text) values ($1, $2, 0, 'user', 'I am agree with you')",
      [id, ALICE],
    );
    const v = await db.query<{ id: string }>(
      "insert into vocabulary (user_id, expression, kind, meaning) values ($1, 'hit the ground running', 'idiom', 'start fast') returning id",
      [ALICE],
    );
    await db.query("insert into review_schedule (user_id, vocabulary_id) values ($1, $2)", [ALICE, v.rows[0].id]);
    await db.query(
      "insert into daily_progress (user_id, progress_date, speaking_seconds, listening_seconds) values ($1, '2026-11-29', 1200, 300)",
      [ALICE],
    );
    return id;
  });
}, 60_000);

describe("schema", () => {
  it("creates a profile for every new auth user with metadata", async () => {
    const r = await db.query<{ timezone: string; display_name: string; current_level: string }>(
      "select timezone, display_name, current_level from profiles where id = $1",
      [ALICE],
    );
    expect(r.rows[0]).toEqual({ timezone: "Europe/Amsterdam", display_name: "Alice", current_level: "B2" });
  });

  it("computes total_seconds in daily_progress", async () => {
    const r = await db.query<{ total_seconds: number }>("select total_seconds from daily_progress where user_id = $1", [ALICE]);
    expect(r.rows[0].total_seconds).toBe(1500);
  });

  it("enables RLS on every public table", async () => {
    const r = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'",
    );
    expect(r.rows.length).toBe(USER_TABLES.length + 1);
    for (const row of r.rows) expect(row.relrowsecurity, row.relname).toBe(true);
  });

  it("rejects audio consent without a timestamp", async () => {
    await expect(db.query("update profiles set audio_retention_consent = true where id = $1", [ALICE])).rejects.toThrow();
  });
});

describe("row level security", () => {
  it("lets the owner read their own rows", async () => {
    const n = await asUser(db, ALICE, async () => (await db.query("select * from conversation_turns")).rows.length);
    expect(n).toBe(1);
  });

  it.each(USER_TABLES)("hides %s rows from another user", async (table) => {
    const n = await asUser(db, BOB, async () => (await db.query(`select * from ${table}`)).rows.length);
    expect(n).toBe(0);
  });

  it("hides other profiles", async () => {
    const rows = await asUser(db, BOB, async () => (await db.query<{ id: string }>("select id from profiles")).rows);
    expect(rows.map((r) => r.id)).toEqual([BOB]);
  });

  it("blocks anonymous access entirely", async () => {
    await expect(asUser(db, null, () => db.query("select * from profiles"))).rejects.toThrow(/permission denied/);
  });

  it("prevents inserting rows on behalf of another user", async () => {
    await expect(
      asUser(db, BOB, () => db.query("insert into learning_sessions (user_id, session_date) values ($1, '2026-11-29')", [ALICE])),
    ).rejects.toThrow(/row-level security/);
  });

  it("prevents attaching rows to someone else's session", async () => {
    await expect(
      asUser(db, BOB, () =>
        db.query(
          "insert into conversation_turns (session_id, user_id, turn_index, speaker, text) values ($1, $2, 5, 'user', 'x')",
          [aliceSession, BOB],
        ),
      ),
    ).rejects.toThrow();
  });

  it("prevents updating or deleting another user's rows (silently affects 0 rows)", async () => {
    const res = await asUser(db, BOB, async () => {
      const u = await db.query("update vocabulary set meaning = 'hacked'");
      const d = await db.query("delete from conversation_turns");
      return [u.affectedRows, d.affectedRows];
    });
    expect(res).toEqual([0, 0]);
  });

  it("prevents moving a row to another owner", async () => {
    await expect(asUser(db, ALICE, () => db.query("update vocabulary set user_id = $1", [BOB]))).rejects.toThrow();
  });

  it("lets users append usage logs", async () => {
    const n = await asUser(db, ALICE, async () => {
      await db.query("insert into usage_logs (user_id, provider, operation) values ($1, 'openai', 'live.session.create')", [ALICE]);
      return (await db.query("select * from usage_logs")).rows.length;
    });
    expect(n).toBe(1);
  });
});

describe("table privileges (newer Supabase projects grant nothing automatically)", () => {
  it("lets signed-in users use every table through explicit grants", async () => {
    const n = await asUser(db, ALICE, async () => {
      for (const t of USER_TABLES) await db.query(`select 1 from ${t} limit 1`);
      return (await db.query("select record_practice_time($1, 'speaking', 0) as v", [aliceSession])).rows.length;
    });
    expect(n).toBe(1);
  });

  it("denies usage log edits at the privilege level, not just by RLS", async () => {
    await expect(asUser(db, ALICE, () => db.query("update usage_logs set status = 'ok'"))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, ALICE, () => db.query("delete from usage_logs"))).rejects.toThrow(/permission denied/);
  });

  it("does not let users delete their profile row", async () => {
    await expect(asUser(db, ALICE, () => db.query("delete from profiles"))).rejects.toThrow(/permission denied/);
  });
});
