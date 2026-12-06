// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { InsufficientManaError, ProtocolClient, SponsorError, TransactionOutcomeUnknownError, identityFromSeed, type SubmitResult } from "@osp/sdk";
import { fakeProvider, fakeReceipt, fixtureDeployment } from "../testing/fixtures";
import { useUsagePrompt } from "../stores/usagePrompt";
import { useToasts } from "../stores/toasts";
import { ActionError, NO_SPONSOR_MESSAGE, PENDING_MANA_MESSAGE, SubmissionDeferredError, humanizeError, paymentBlocker, submitAction, unsentRetryAt, withAccountSubmission, type SubmitContext, type SubmissionProgress } from "./submit";

const me = identityFromSeed(new Uint8Array(32).fill(7));
afterEach(() => { vi.unstubAllGlobals(); useToasts.getState().clear(); useUsagePrompt.setState({ notice: undefined, dismissed: {} }); });

describe("background sharing and user transaction ordering", () => {
  it("keeps definitely refused resource reservations queued without a funding prompt", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    const operation = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    const errors = [new Error('{"error":"insufficient pending account resources","code":104}'), new SponsorError("invalid_transaction", "chain rejected the transaction: insufficient pending account resources", { status: 400 })];
    for (const error of errors) {
      expect(humanizeError(error)).toBe(PENDING_MANA_MESSAGE);
      expect(unsentRetryAt(error)).toBeGreaterThan(Date.now());
      vi.spyOn(client, "submit").mockRejectedValue(error);
      await expect(submitAction({ client, signer: me.signer, payment: "self-only" }, [operation], { label: "Appreciating", quietProgress: true, deferUnsentRetry: true })).rejects.toBeInstanceOf(SubmissionDeferredError);
      expect(useToasts.getState().toasts).toHaveLength(0);
      expect(useUsagePrompt.getState().notice).toBeUndefined();
    }
    const unknown = new TransactionOutcomeUnknownError({ id: "maybe-sent" }, { rpc_error: errors[0]!.message } as never);
    expect(unsentRetryAt(unknown)).toBeUndefined();
  });
  it("leaves explicit stale-nonce refusals to the owning queue without flashing a failed tip", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    const operation = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    vi.spyOn(client, "submit").mockRejectedValue(new SponsorError("invalid_transaction", "invalid account nonce", { status: 400 }));
    await expect(submitAction({ client, signer: me.signer, payment: "self-only" }, [operation], { label: "Tip", quietProgress: true, deferUnsentRetry: true })).rejects.toBeInstanceOf(SubmissionDeferredError);
    expect(useToasts.getState().toasts).toHaveLength(0);
  });
  it("keeps a deferred preflight quiet and never submits it", async () => {
    const provider = fakeProvider();
    const client = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
    const operation = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    await expect(submitAction({ client, signer: me.signer, payment: "self-only" }, [operation], { label: "Queued reaction", quietProgress: true, beforeSubmit: async () => { throw new SubmissionDeferredError("Waiting for a payment"); } })).rejects.toBeInstanceOf(SubmissionDeferredError);
    expect(provider.sent).toHaveLength(0);
    expect(useToasts.getState().toasts).toHaveLength(0);
  });
  it("runs one fresh preflight inside the account lock for an action without hosted content", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    const operation = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    const beforeSubmit = vi.fn();
    await submitAction({ client, signer: me.signer, payment: "self-only" }, [operation], { label: "Following", beforeSubmit });
    expect(beforeSubmit).toHaveBeenCalledTimes(1);
  });
  it("waits for another browser tab's account lock before preparing a transaction", async () => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let requested!: () => void;
    const entered = new Promise<void>(resolve => { requested = resolve; });
    const request = vi.fn(async (_name: string, action: () => Promise<unknown>) => { requested(); await held; return action(); });
    vi.stubGlobal("navigator", { locks: { request } });
    const provider = fakeProvider();
    const client = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
    const op = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    const submitted = submitAction({ client, signer: me.signer, payment: "self-only" }, [op], { label: "Following" });
    await entered;
    expect(provider.sent).toHaveLength(0);
    expect(request).toHaveBeenCalledWith(`osp:submit:${client.chainId}:${me.account}`, expect.any(Function));
    release();
    await submitted;
    expect(provider.sent).toHaveLength(1);
  });
  it("queues a user action behind key sharing for the same account, even after an endpoint change", async () => {
    const provider = fakeProvider();
    const client = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
    const ctx: SubmitContext = { client, signer: me.signer, payment: "self-only" };
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    let started!: () => void;
    const ready = new Promise<void>((resolve) => { started = resolve; });
    const background = withAccountSubmission(ctx, async () => { started(); await blocked; });
    await ready;
    const operation = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    const nextClient = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
    const userAction = submitAction({ ...ctx, client: nextClient }, [operation], { label: "Following" });
    await Promise.resolve();
    expect(provider.sent).toHaveLength(0);
    release();
    await Promise.all([background, userAction]);
    expect(provider.sent).toHaveLength(1);
  });

  it("does not leave user actions blocked when background sharing fails", async () => {
    const provider = fakeProvider();
    const client = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
    const ctx: SubmitContext = { client, signer: me.signer, payment: "self-only" };
    await expect(withAccountSubmission(ctx, async () => { throw new Error("offline"); })).rejects.toThrow("offline");
    const operation = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    await submitAction(ctx, [operation], { label: "Following" });
    expect(provider.sent).toHaveLength(1);
  });
});

describe("truthful transaction progress", () => {
  const receipt = (): SubmitResult => ({ transaction: { id: "transaction-123" }, receipt: fakeReceipt({ id: "transaction-123" }), events: [], rcUsed: "1", sponsored: false, refusals: [] });
  it("distinguishes preparation, sending and acceptance from confirmed block inclusion", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    let accept!: () => void, confirm!: () => void, ready!: () => void;
    const accepted = new Promise<void>(resolve => { accept = resolve; });
    const confirmed = new Promise<void>(resolve => { confirm = resolve; });
    const entered = new Promise<void>(resolve => { ready = resolve; });
    vi.spyOn(client, "submit").mockImplementation(async options => {
      const result = receipt();
      await options.beforeBroadcast?.(result.transaction); ready();
      await accepted; options.onBroadcast?.(result);
      await confirmed; return { ...result, block: { blockId: "block-77", blockNumber: 77 } };
    });
    const progress: SubmissionProgress[] = [];
    const action = submitAction({ client, signer: me.signer, payment: "self-only" }, [], { label: "Recording answer", success: "Answer recorded", onProgress: value => { progress.push(value); } });
    expect(progress[0]?.stage).toBe("queued"); await entered;
    expect(progress.map(p => p.stage)).toEqual(["queued", "preparing", "sending"]);
    expect(useToasts.getState().toasts[0]).toMatchObject({ kind: "pending", message: "Sending to the network…", details: ["Transaction transaction-123"] });
    accept(); await accepted; await Promise.resolve();
    expect(progress.at(-1)?.stage).toBe("confirming");
    expect(useToasts.getState().toasts[0]?.kind).toBe("pending");
    confirm(); await action;
    expect(progress.at(-1)?.stage).toBe("confirmed");
    expect(useToasts.getState().toasts).toHaveLength(1);
    expect(useToasts.getState().toasts[0]).toMatchObject({ kind: "success", title: "Answer recorded", message: "Confirmed on the network.", sticky: false });
    expect(useToasts.getState().toasts[0]?.details).toContain("Confirmed in block 77");
  });

  it("never calls an accepted transaction confirmed when its caller skips inclusion", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    vi.spyOn(client, "submit").mockResolvedValue(receipt());
    await submitAction({ client, signer: me.signer, payment: "self-only" }, [], { label: "Sending", success: "Recorded", waitForReceipt: false });
    expect(useToasts.getState().toasts[0]).toMatchObject({ kind: "info", title: "Sending: sent", sticky: true });
    expect(useToasts.getState().toasts[0]?.message).toContain("confirmation is pending");
    useToasts.getState().clear();
    await submitAction({ client, signer: me.signer, payment: "self-only" }, [], { label: "Sending", waitForReceipt: false, quietProgress: true });
    expect(useToasts.getState().toasts).toHaveLength(0);
  });

  it("keeps an unknown outcome visible with its transaction ID and does not retry", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    const send = vi.spyOn(client, "submit").mockRejectedValue(new TransactionOutcomeUnknownError(receipt().transaction, fakeReceipt({ id: "transaction-123" }, { rpc_error: "timeout" })));
    const progress = vi.fn();
    await expect(submitAction({ client, signer: me.signer, payment: "self-only" }, [], { label: "Recording answer", onProgress: progress })).rejects.toBeInstanceOf(ActionError);
    expect(send).toHaveBeenCalledOnce();
    expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({ stage: "pending", transactionId: "transaction-123" }));
    expect(useToasts.getState().toasts).toHaveLength(1);
    expect(useToasts.getState().toasts[0]).toMatchObject({ kind: "info", title: "Recording answer: confirmation pending", sticky: true });
    expect(useToasts.getState().toasts[0]?.details).toContain("Transaction transaction-123");
  });

  it("does not let an inline feedback observer fail a successful transaction", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    const send = vi.spyOn(client, "submit").mockResolvedValue({ ...receipt(), block: { blockId: "confirmed" } });
    await expect(submitAction({ client, signer: me.signer, payment: "self-only" }, [], { label: "Following", onProgress: () => { throw Error("unmounted feedback"); } })).resolves.toMatchObject({ block: { blockId: "confirmed" } });
    expect(send).toHaveBeenCalledOnce(); expect(useToasts.getState().toasts[0]?.kind).toBe("success");
  });

  it("contains asynchronous feedback failures without delaying or repeating a transaction", async () => {
    const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
    const send = vi.spyOn(client, "submit").mockResolvedValue({ ...receipt(), block: { blockId: "confirmed" } });
    const observer = vi.fn(async () => { throw Error("feedback disconnected"); });
    await expect(submitAction({ client, signer: me.signer, payment: "self-only" }, [], { label: "Following", onProgress: observer })).resolves.toMatchObject({ block: { blockId: "confirmed" } });
    await Promise.resolve();
    expect(observer).toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce(); expect(useToasts.getState().toasts[0]?.kind).toBe("success");
  });
});

describe("submitAction payment preference", () => {
  it("explains a nonce rejection without asking users to fund Mana or change networks", () => {
    const error = new SponsorError("invalid_transaction", "chain rejected the transaction: invalid account nonce", { status: 400 });
    expect(humanizeError(error)).toContain("Another transaction");
    expect(humanizeError(error)).not.toContain("Check the network");
    const legacy = new InsufficientManaError(me.account, [{ endpoint: "https://sponsor.test", error }]);
    expect(humanizeError(legacy)).toBe(humanizeError(error));
  });
  it("explains a stale friend removal instead of suggesting a network change", () => {
    const error = new SponsorError("invalid_transaction", "transaction reverted: not friends");
    expect(humanizeError(error)).toContain("no longer friends");
    expect(humanizeError(error)).not.toContain("Check the network");
  });
  it("explains exhausted account Mana when the sponsor refusal already fell back to self-pay", () => {
    const error = new InsufficientManaError(me.account, [{
      endpoint: "https://sponsor.test", error: new SponsorError("quota_exceeded", "daily allowance exhausted"),
    }]);
    expect(humanizeError(error)).toContain("available Mana");
    expect(humanizeError(error)).not.toContain("free daily usage");
  });

  it("stops an unfunded self-payment before it reaches the RPC", async () => {
    const provider = fakeProvider({ rc: { [me.account]: "0" } });
    const client = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
    const operation = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    await expect(submitAction({ client, signer: me.signer, payment: "self-only" }, [operation], { label: "Following" })).rejects.toThrow("available Mana");
    expect(provider.sent).toHaveLength(0);
    expect(useToasts.getState().toasts.some((t) => t.message?.includes("available Mana"))).toBe(true);
  });

  it("refuses to self-pay under 'sponsors only' when no sponsor is configured", async () => {
    const provider = fakeProvider();
    const client = new ProtocolClient({ rpc: provider, deployment: fixtureDeployment() });
    const op = await client.ops.relationships.follow({ follower: me.account, target: me.account });
    await expect(submitAction({ client, signer: me.signer, payment: "sponsor-only" }, [op], { label: "Following" })).rejects.toThrow(ActionError);
    await expect(submitAction({ client, signer: me.signer, payment: "sponsor-only" }, [op], { label: "Following" })).rejects.toThrow(NO_SPONSOR_MESSAGE);
    expect(provider.sent).toHaveLength(0);
    expect(useToasts.getState().toasts.some((t) => t.message === NO_SPONSOR_MESSAGE)).toBe(true);
    // the other preferences still submit (self-pay through the fake node)
    const result = await submitAction({ client, signer: me.signer, payment: "sponsor-then-self" }, [op], { label: "Following" });
    expect(result.sponsored).toBe(false);
    expect(provider.sent).toHaveLength(1);
  });

  it("explains the blocker for the UI", () => {
    expect(paymentBlocker("sponsor-only", 0)).toBe(NO_SPONSOR_MESSAGE);
    expect(paymentBlocker("sponsor-only", 1)).toBeUndefined();
    expect(paymentBlocker("sponsor-then-self", 0)).toBeUndefined();
    expect(paymentBlocker("self-only", 0)).toBeUndefined();
  });
});

it("lets the game's inline notice own pending feedback without duplicate popup warnings", async () => {
  const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
  const tx = { id: "saved-game-transaction" };
  const send = vi.spyOn(client, "submit").mockRejectedValue(new TransactionOutcomeUnknownError(tx, fakeReceipt(tx, { rpc_error: "timeout" })));
  await expect(submitAction({ client, signer: me.signer, payment: "self-only" }, [], { label: "Publishing your claim", quietProgress: true, inlinePending: true })).rejects.toBeInstanceOf(ActionError);
  expect(send).toHaveBeenCalledOnce(); expect(useToasts.getState().toasts).toHaveLength(0);
});
