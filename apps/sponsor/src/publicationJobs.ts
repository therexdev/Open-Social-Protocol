/** Durable relay of exact user-signed publications. No signing keys from users,
 * no mutable operations, and no transfers/approvals in this queue. */
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import type { TransactionJson, TransactionReceipt } from "@osp/sdk";
import { SponsorRefusal } from "./validate.js";

export interface PublicationJobDeps {
  validate(tx: unknown): Promise<{ account: string }>;
  broadcast(tx: TransactionJson): Promise<{ transaction: TransactionJson; receipt: TransactionReceipt }>;
  /** undefined means not yet found; false is a confirmed rejection. */
  confirmed(tx: TransactionJson): Promise<boolean | undefined>;
  now?: () => number;
}
type Job = { id: string; token: string; account: string; transaction_json: string; uploads_json: string; state: string; attempts: number; next_at: number; created_at: number; error: string; result_json: string };
type UploadRef = { id: string; token: string; hash: string; size: number };
const fail = (message: string) => new SponsorRefusal("invalid_transaction", message);
const tokenEqual = (a: unknown, b: string) => typeof a === "string" && /^[a-f0-9]{64}$/.test(a) && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export async function registerPublicationJobs(app: FastifyInstance, db: DatabaseSync, deps: PublicationJobDeps) {
  const now = deps.now ?? Date.now;
  db.exec(`CREATE TABLE IF NOT EXISTS publication_jobs (
    id TEXT PRIMARY KEY, token TEXT NOT NULL, account TEXT NOT NULL, transaction_json TEXT NOT NULL,
    uploads_json TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL, created_at INTEGER NOT NULL, error TEXT NOT NULL DEFAULT '', result_json TEXT NOT NULL DEFAULT ''
  ); CREATE INDEX IF NOT EXISTS publication_jobs_pending ON publication_jobs(state,next_at)`);
  let stopped = false, working: Promise<void> | undefined;
  const ready = (refs: UploadRef[]) => refs.every(ref => {
    const file = db.prepare("SELECT size FROM media_files WHERE hash=?").get(ref.hash) as { size: number } | undefined;
    return file?.size === ref.size;
  });
  const pump = () => {
    if (working || stopped) return;
    working = (async () => {
      const jobs = db.prepare("SELECT * FROM publication_jobs WHERE state IN ('waiting','sending','confirming') AND next_at <= ? ORDER BY created_at LIMIT 8").all(now()) as Job[];
      for (const job of jobs) {
        if (stopped) break;
        // An author has one outstanding nonce. Do not run a newer job first.
        const earlier = db.prepare("SELECT 1 FROM publication_jobs WHERE account=? AND created_at < ? AND state IN ('waiting','sending','confirming') LIMIT 1").get(job.account, job.created_at);
        if (earlier) continue;
        const tx = JSON.parse(job.transaction_json) as TransactionJson;
        try {
          {
            const confirmed = await deps.confirmed(tx);
            if (confirmed === true) {
              db.prepare("UPDATE publication_jobs SET state='published',error='' WHERE id=?").run(job.id); continue;
            }
            if (confirmed === false) { db.prepare("UPDATE publication_jobs SET state='review',error=? WHERE id=?").run("The network rejected this publication. Open your saved draft to review and retry.", job.id); continue; }
            // Ambiguous send is never replaced or rebuilt. Only rebroadcast the
            // same signed bytes after a grace period, and reconcile first.
            if (job.state === "confirming" && job.next_at + 60_000 > now()) continue;
          }
          if (job.created_at + 7 * 86_400_000 < now()) {
            db.prepare("UPDATE publication_jobs SET state='review',error=? WHERE id=?").run("This publication needs renewed authorization. Your uploaded files are retained.", job.id); continue;
          }
          const refs = JSON.parse(job.uploads_json) as UploadRef[];
          for(const ref of refs){
            const upload=db.prepare("SELECT received,size,completed FROM media_uploads WHERE id=?").get(ref.id) as {received:number;size:number;completed:number}|undefined;
            if(!upload || upload.received!==upload.size || !upload.completed) throw fail("The received upload failed its fingerprint check. Reselect the original file before publishing.");
          }
          if (!ready(refs)) { db.prepare("UPDATE publication_jobs SET next_at=? WHERE id=?").run(now() + 5000, job.id); continue; }
          // Persist the uncertain state BEFORE touching the network.
          db.prepare("UPDATE publication_jobs SET state='sending',attempts=attempts+1,next_at=? WHERE id=?").run(now() + 20_000, job.id);
          const result = await deps.broadcast(tx);
          db.prepare("UPDATE publication_jobs SET state=?,result_json=?,next_at=?,error='' WHERE id=?")
            .run(result.receipt.reverted ? "review" : "confirming", JSON.stringify(result), now() + 5000, job.id);
        } catch (error) {
          const refusal = error instanceof SponsorRefusal ? error : undefined;
          const review = refusal && ["invalid_signature", "chain_mismatch", "method_not_allowed", "invalid_transaction"].includes(refusal.category) && !/pending.*resources|mana|resource|temporar/i.test(refusal.message);
          db.prepare("UPDATE publication_jobs SET state=?,error=?,next_at=? WHERE id=?").run(review ? "review" : "confirming",
            review ? "This signed publication can no longer be sent. Open the saved draft to check its account nonce and audience before retrying." : "The server is checking delivery and will retry the same signed publication.",
            now() + Math.min(300_000, 5000 * 2 ** Math.min(6, job.attempts)), job.id);
        }
      }
    })().finally(() => { working = undefined; });
  };
  app.post("/v1/publication-jobs", { bodyLimit: 2 * 1024 * 1024 }, async (request, reply) => {
    const body = request.body as { transaction?: unknown; uploads?: unknown } | undefined;
    if (!body || !Array.isArray(body.uploads) || body.uploads.length < 1 || body.uploads.length > 100) throw fail("Provide 1–100 original/preview upload receipts.");
    const { account } = await deps.validate(body.transaction);
    const tx = body.transaction as TransactionJson;
    if (!tx.id || tx.id.length > 100) throw fail("A signed transaction ID is required.");
    const previous = db.prepare("SELECT * FROM publication_jobs WHERE id=?").get(tx.id) as Job | undefined;
    if (previous) {
      if (previous.account !== account) throw fail("This transaction belongs to another account.");
      return { id: previous.id, token: previous.token, state: previous.state, safeToClose: true };
    }
    const count = db.prepare("SELECT COUNT(*) AS n FROM publication_jobs WHERE account=? AND state IN ('waiting','sending','confirming')").get(account) as { n: number };
    if (count.n >= 4) throw new SponsorRefusal("quota_exceeded", "Wait for your earlier publications to finish.");
    const refs = body.uploads as UploadRef[];
    for (const ref of refs) {
      if (!ref || typeof ref.id !== "string" || typeof ref.hash !== "string" || !Number.isSafeInteger(ref.size)) throw fail("Invalid upload receipt.");
      const upload = db.prepare("SELECT * FROM media_uploads WHERE id=?").get(ref.id) as { token: string; account: string; hash: string; size: number; received: number; completed: number } | undefined;
      if (!upload || !tokenEqual(ref.token, upload.token) || upload.account !== account || upload.hash !== ref.hash || upload.size !== ref.size || upload.received !== upload.size || !upload.completed)
        throw fail("Wait for every file to finish transferring before closing the app.");
    }
    const at = now(), token = randomBytes(32).toString("hex");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO publication_jobs(id,token,account,transaction_json,uploads_json,state,next_at,created_at) VALUES(?,?,?,?,?,'waiting',?,?)")
        .run(tx.id, token, account, JSON.stringify(tx), JSON.stringify(refs), at, at);
      for (const ref of refs) db.prepare("UPDATE media_uploads SET expires=MAX(expires,?) WHERE id=?").run(at + 8 * 86_400_000, ref.id);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    pump();
    return reply.code(202).send({ id: tx.id, token, state: "waiting", safeToClose: true });
  });
  app.get("/v1/publication-jobs/:id", async request => {
    const id = (request.params as { id: string }).id;
    const job = db.prepare("SELECT * FROM publication_jobs WHERE id=?").get(id) as Job | undefined;
    if (!job || !tokenEqual(request.headers["x-osp-job-token"], job.token)) throw fail("Publication job not found.");
    return { id: job.id, state: job.state, safeToClose: true, error: job.error || undefined,
      ...(job.result_json && { result: JSON.parse(job.result_json) }) };
  });
  const timer = setInterval(pump, 3000); timer.unref(); pump();
  return async () => { stopped = true; clearInterval(timer); await working; };
}
