// SEC-06 (COM-SEC-02): the health endpoint says which build runs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
process.env.WORKER_ENABLED = "false";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-version-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");
process.env.GIT_SHA = "";
const { readGitSha } = await import("./version.js");
const { initDb, sequelize } = await import("./db.js");
const { default: app } = await import("./index.js");

const A = "a".repeat(40), B = "b".repeat(40), C = "c".repeat(40);
function fakeRepo(files) {
  const dir = fs.mkdtempSync(path.join(temp, "repo-"));
  for (const [p, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, ".git", p)), { recursive: true });
    fs.writeFileSync(path.join(dir, ".git", p), body);
  }
  return dir;
}

let server, base;
before(async () => {
  await initDb();
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await sequelize.close();
  await dropTestDb();
  fs.rmSync(temp, { recursive: true, force: true });
});

test("SEC-06: readGitSha reads detached, loose and packed refs, and refuses bad input", () => {
  assert.equal(readGitSha(fakeRepo({ HEAD: A + "\n" })), A);
  assert.equal(readGitSha(fakeRepo({ HEAD: "ref: refs/heads/main\n", "refs/heads/main": B + "\n" })), B);
  assert.equal(readGitSha(fakeRepo({ HEAD: "ref: refs/heads/main\n", "packed-refs": `# pack-refs\n${C} refs/heads/main\n` })), C);
  assert.equal(readGitSha(fakeRepo({ HEAD: "ref: ../../etc/passwd\n" })), null);
  assert.equal(readGitSha(fakeRepo({ HEAD: "ref: refs/heads/main\n", "refs/heads/main": "not-a-sha\n" })), null);
  assert.equal(readGitSha(temp), null, "no .git folder");
  // A git worktree: .git is a file pointing at its own folder; refs are shared.
  const main = fakeRepo({ "packed-refs": `${A} refs/heads/feature\n` });
  const wtGit = path.join(main, ".git", "worktrees", "wt");
  fs.mkdirSync(wtGit, { recursive: true });
  fs.writeFileSync(path.join(wtGit, "HEAD"), "ref: refs/heads/feature\n");
  fs.writeFileSync(path.join(wtGit, "commondir"), "../..\n");
  const wt = fs.mkdtempSync(path.join(temp, "wt-"));
  fs.writeFileSync(path.join(wt, ".git"), `gitdir: ${wtGit}\n`);
  assert.equal(readGitSha(wt), A);
  fs.writeFileSync(path.join(wtGit, "HEAD"), B + "\n");
  assert.equal(readGitSha(wt), B, "detached worktree");
});

test("SEC-06: GET /health returns the short commit, start time, DB state and no-store", async () => {
  const r = await fetch(base + "/api/v1/health");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const body = await r.json();
  assert.equal(body.status, "ok");
  assert.equal(body.db, "connected");
  // From a git checkout the commit is known and matches it; from a tarball or
  // a Docker build there is no .git, and health says null instead.
  const sha = readGitSha();
  if (sha) assert.equal(body.gitSha, sha.slice(0, 12));
  else assert.equal(body.gitSha, null);
  assert.ok(!Number.isNaN(Date.parse(body.startedAt)));
});
