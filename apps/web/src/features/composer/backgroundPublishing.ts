import type { ProtocolClient } from "@osp/sdk";
import { SubmissionDeferredError, unsentRetryAt } from "../../tx/submit";
import { toBase64url } from "../../util/bytes";
import type { DraftRecord } from "../../vault/store";
import { listDrafts, saveDraft } from "./drafts";
import { publishDraft, reconcileDraft, type PublishDeps, type PublishRequest } from "./publishDraft";

export const publicationScope = (protocol: ProtocolClient): string => `${protocol.chainId}:${protocol.deployment.contracts.publications.address}`;
const starting = new Map<string, Promise<DraftRecord>>();
const running = new Map<string, Promise<void>>();
const accounts = new Map<string, Promise<void>>();
const jobKey = (deps: PublishDeps, id: string) => `${publicationScope(deps.protocol)}:${deps.session.identity.account}:${id}`;
export const publicationRunning = (deps: PublishDeps, id: string): boolean => starting.has(jobKey(deps, id)) || running.has(jobKey(deps, id));
/** Resolves after encrypted local persistence. The network job survives route changes. */
export function startPublication(deps: PublishDeps, request: PublishRequest): Promise<DraftRecord> {
  const key = jobKey(deps, request.draft.id);
  const existing = starting.get(key);
  if (existing) return existing;
  const accepted = (async () => {
    deps.assertActive?.();
    if (request.draft.account !== deps.session.identity.account) throw new Error("Unlock the account that wrote this post.");
    const scope = publicationScope(deps.protocol);
    if (request.draft.scope && request.draft.scope !== scope) throw new Error("Switch back to this post's network to resume it.");
    const draft: DraftRecord = { ...request.draft, scope, state: "queued", lastError: undefined, retryAt: undefined, updatedAt: Date.now(),
      ...(request.media && { media: request.media.map(m => ({ ...m, contentHash: toBase64url(m.contentHash) })) }) };
    await saveDraft(deps.session, draft);
    const accountKey = `${scope}:${draft.account}`;
    const work = async () => {
      try {
        deps.assertActive?.();
        const saved = await listDrafts(deps.session);
        const current = saved.find(d => d.id === draft.id);
        if (!current || current.state === "published") return;
        // An earlier uncertain post may still claim the next sequence or create
        // the private reading key. Keep later posts saved until it is resolved.
        if (saved.some(d => d.id !== draft.id && d.scope === scope && (d.state === "unknown" || d.state === "submitting"))) {
          await saveDraft(deps.session, { ...current, lastError: "Waiting for an earlier post to confirm. Check the posting queue for its status." });
          return;
        }
        // Build only when earlier publications have finished: each new post needs
        // the next author sequence and the current trusted friends-audience key.
        deps.onProgress?.(draft.id, { stage: "preparing", uploadedBytes: 0, totalBytes: 0 });
        await publishDraft({ ...deps, background: true }, { draft: current });
      } catch (error) {
        const current = (await listDrafts(deps.session)).find(d => d.id === draft.id);
        if (current && current.state !== "unknown" && current.state !== "published") {
          const retryAt = error instanceof SubmissionDeferredError ? Date.now() + 3000 : unsentRetryAt(error);
          await saveDraft(deps.session, { ...current, state: retryAt ? "queued" : "failed", retryAt, updatedAt: Date.now(),
            lastError: retryAt ? "The network is busy. Your saved post will retry automatically." : error instanceof Error ? error.message : String(error) });
        }
      } finally { deps.onProgress?.(draft.id, undefined); }
    };
    const task = (accounts.get(accountKey) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      if (typeof navigator !== "undefined" && navigator.locks) await navigator.locks.request(`osp-publish:${accountKey}`, work);
      else await work();
    });
    accounts.set(accountKey, task);
    running.set(key, task);
    // Every rejection is handled. A failed local write must never resend a job.
    void task.catch(() => undefined).finally(() => {
      starting.delete(key); running.delete(key);
      if (accounts.get(accountKey) === task) accounts.delete(accountKey);
    });
    return draft;
  })();
  starting.set(key, accepted);
  void accepted.catch(() => { starting.delete(key); });
  return accepted;
}

/** Resolve uncertain attempts before releasing later posts, regardless of local
 * write order. One failed status lookup must not skip every other draft. */
export async function checkPublications(deps: PublishDeps): Promise<void> {
  const scope = publicationScope(deps.protocol);
  const pending = () => listDrafts(deps.session).then(drafts => drafts.filter(d => d.scope === scope && d.account === deps.session.identity.account));
  for (const draft of await pending()) {
    deps.assertActive?.();
    if (publicationRunning(deps, draft.id) || (draft.state !== "submitting" && draft.state !== "unknown")) continue;
    try {
      if (!(await reconcileDraft(deps, draft)) && draft.state === "submitting") {
        await saveDraft(deps.session, { ...draft, state: "unknown", lastError: "Confirmation is taking longer. Checking automatically; your post is saved." });
      }
    } catch { /* A failed lookup is not proof that an attempt was rejected. */ }
  }
  for (const draft of (await pending()).sort((a, b) => a.createdAt - b.createdAt)) {
    deps.assertActive?.();
    if (draft.state !== "queued" || publicationRunning(deps, draft.id) || (draft.retryAt ?? 0) > Date.now()) continue;
    await startPublication(deps, { draft });
  }
}
/** Test/diagnostic hook: waiting never submits anything. */
export async function waitForPublication(deps: PublishDeps, id: string): Promise<void> {
  await starting.get(jobKey(deps, id));
  await running.get(jobKey(deps, id));
}
