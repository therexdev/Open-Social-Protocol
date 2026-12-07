import type { TransactionJson, TransactionReceipt } from "@osp/sdk";
import type { DraftRecord } from "../vault/store";
export interface JobState { id: string; token?: string; safeToClose?: boolean; state: string; error?: string; result?: { transaction: TransactionJson; receipt: TransactionReceipt } }
export async function readPublicationJob(job: NonNullable<DraftRecord["serverJob"]>): Promise<JobState> {
  const response = await fetch(`${job.endpoint}/${encodeURIComponent(job.id)}`, { headers: { "x-osp-job-token": job.token }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw Error("Could not check the server publication. It is retained; do not submit a duplicate.");
  return response.json();
}
export async function acceptPublication(endpoint: string, transaction: TransactionJson, uploads: unknown[]): Promise<NonNullable<DraftRecord["serverJob"]>> {
  const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ transaction, uploads }) });
  const receipt = await response.json() as Omit<JobState,"error"> & { error?: string | { message?: string } };
  if (!response.ok || !receipt.token || !receipt.safeToClose || receipt.id !== transaction.id) throw Error(typeof receipt.error === "string" ? receipt.error : (receipt.error as { message?: string })?.message ?? "The server did not acknowledge this publication. Keep the app open and check the saved posting queue.");
  const job = { endpoint, id: receipt.id, token: receipt.token };
  return job;
}
export async function handoffPublication(endpoint: string, transaction: TransactionJson, uploads: unknown[], accepted: (job: NonNullable<DraftRecord["serverJob"]>) => Promise<void>) {
  const job = await acceptPublication(endpoint,transaction,uploads);
  await accepted(job);
  for (;;) {
    const state = await readPublicationJob(job);
    if (state.state === "review") throw Error(state.error ?? "Open your saved draft to review this publication.");
    // A confirmed ledger idempotency record is sufficient even after the relay
    // restarted between broadcast and persisting its HTTP response.
    if (state.state === "published") return state.result ?? { transaction, receipt: { id: transaction.id! } as TransactionReceipt };
    await new Promise<void>(resolve => setTimeout(resolve, 3000));
  }
}
