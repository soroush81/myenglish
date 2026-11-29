import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
let db: PGlite;

async function newSession(startedSecondsAgo: number) {
  return asUser(db, ALICE, async () => {
    const r = await db.query<{ id: string }>(
      `insert into learning_sessions (user_id, session_date, kind, status, started_at)
       values ($1, '2026-11-29', 'speaking', 'active', now() - make_interval(secs => $2)) returning id`,
      [ALICE, startedSecondsAgo],
    );
    return r.rows[0].id;
  });
}

const record = (user: string, id: string, activity: string, seconds: number) =>
  asUser(db, user, async () => (await db.query<{ v: number }>("select record_practice_time($1, $2, $3) as v", [id, activity, seconds])).rows[0].v);

const progress = () =>
  db.query<{ speaking_seconds: number; total_seconds: number }>("select speaking_seconds, total_seconds from daily_progress where user_id = $1", [ALICE]);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, ALICE);
  await createUser(db, BOB);
}, 60_000);

describe("record_practice_time", () => {
  it("adds real time to the session and to daily progress", async () => {
    const id = await newSession(600);
    expect(await record(ALICE, id, "speaking", 300)).toBe(300);
    expect((await progress()).rows[0]).toMatchObject({ speaking_seconds: 300, total_seconds: 300 });
  });

  it("caps reported time at wall-clock time since the session started", async () => {
    const id = await newSession(120);
    const added = await record(ALICE, id, "speaking", 3600);
    expect(added).toBeGreaterThanOrEqual(119);
    expect(added).toBeLessThanOrEqual(122);
    // Nothing left to add: the session's whole elapsed time is already counted.
    expect(await record(ALICE, id, "speaking", 3600)).toBeLessThanOrEqual(2);
  });

  it("refuses another user's session", async () => {
    const id = await newSession(600);
    await expect(record(BOB, id, "speaking", 60)).rejects.toThrow(/session not found/);
  });

  it("rejects invalid activities and negative time", async () => {
    const id = await newSession(600);
    await expect(record(ALICE, id, "napping", 60)).rejects.toThrow(/invalid activity/);
    await expect(record(ALICE, id, "speaking", -5)).rejects.toThrow();
  });
});
