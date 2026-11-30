// SEC-06 (COM-SEC-02): which build is running. GIT_SHA wins when the deploy
// sets it; otherwise the commit is read once from the checkout's .git folder
// (the server runs from a git checkout). Read only, no git process is run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHA_RE = /^[0-9a-f]{40}$/;

export function readGitSha(dir = root) {
  try {
    let git = path.join(dir, ".git");
    // A worktree has a .git file ("gitdir: <path>") instead of a folder; its
    // refs live in the shared folder named by "commondir".
    if (fs.statSync(git).isFile()) {
      const to = fs.readFileSync(git, "utf8").trim().replace(/^gitdir:\s*/, "");
      git = path.resolve(dir, to);
    }
    let common = git;
    if (fs.existsSync(path.join(git, "commondir")))
      common = path.resolve(git, fs.readFileSync(path.join(git, "commondir"), "utf8").trim());
    const head = fs.readFileSync(path.join(git, "HEAD"), "utf8").trim();
    if (SHA_RE.test(head)) return head; // detached HEAD
    const ref = head.startsWith("ref: ") ? head.slice(5).trim() : "";
    if (!ref || ref.includes("..") || !ref.startsWith("refs/")) return null;
    for (const d of [git, common]) {
      const loose = path.join(d, ref);
      if (fs.existsSync(loose)) {
        const sha = fs.readFileSync(loose, "utf8").trim();
        return SHA_RE.test(sha) ? sha : null;
      }
    }
    const packed = fs.readFileSync(path.join(common, "packed-refs"), "utf8");
    const line = packed.split("\n").find((l) => l.endsWith(" " + ref));
    const sha = line ? line.split(" ")[0] : "";
    return SHA_RE.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

let cached;
export function buildSha() {
  if (cached === undefined) {
    const env = String(process.env.GIT_SHA || "").trim().toLowerCase();
    cached = /^[0-9a-f]{7,40}$/.test(env) ? env : readGitSha();
  }
  return cached;
}
export const startedAt = new Date();
