import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { contentReference, contentReferenceUri, toBase64url, utf8, type PollView } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
const h = vi.hoisted(() => ({ load: vi.fn(), read: vi.fn(), answer: vi.fn(), submit: vi.fn(), vote: vi.fn(), check: vi.fn() }));
vi.mock("../../api/services", () => { const protocol = { contracts: { contentLoader: h.load }, reads: { publications: { get_poll: h.read } } }; return { useServices: () => ({ protocol }) }; });
vi.mock("../session", () => ({ useCanAct: () => ({ ok: true }), useSubmitContext: () => ({ signer: { getAddress: () => "alice" }, client: { ops: { publications: { answer_poll: h.answer }, token: { vote: h.vote } }, reads: { publications: { get_poll: h.read } } } }) }));
vi.mock("../../tx/submit", () => ({ submitAction: h.submit }));
vi.mock("../../tx/confirmation", async importOriginal => ({ ...await importOriginal<typeof import("../../tx/confirmation")>(), checkActionConfirmation: h.check }));
import { PollCard } from "./PollCard";
let root: Root, container: HTMLDivElement;
const id = new Uint8Array(32).fill(1);
const poll = { definition: { question: "Choose?", options: ["A", "B"], closes_at: String(Date.now() + 3600000) }, counts: [0, 0], participants: 0, engagement_participants: 0, engagement_milli: "0" };
const post = { postId: toBase64url(id), poll } as PostView;
beforeEach(() => { vi.clearAllMocks(); h.read.mockResolvedValue({ value: poll, now: String(Date.now()) }); h.answer.mockResolvedValue({ poll: true }); h.submit.mockResolvedValue({}); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });
async function render() { await act(async () => root.render(<PollCard post={post}/>)); }
it("submits option zero without an automatic upvote", async () => {
  await render();
  expect(container.querySelector(".hint")?.textContent).toBe(`Closes ${new Date(Number(poll.definition.closes_at)).toLocaleString()}`);
  expect(container.textContent).not.toContain("engagement");
  expect(container.textContent).not.toContain("Answers are public");
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(h.answer).toHaveBeenCalledWith({ actor: "alice", post_id: id, option: 0 });
  expect(h.submit).toHaveBeenCalledTimes(1); expect(h.vote).not.toHaveBeenCalled();
});
it("preselects an existing ballot and requires a changed answer", async () => {
  h.read.mockResolvedValue({ value: poll, ballot: { option: 0 }, now: String(Date.now()) }); await render();
  expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
  await act(async () => container.querySelectorAll<HTMLInputElement>("input")[1]!.click());
  expect(container.querySelector<HTMLButtonElement>("button")!.disabled).toBe(false);
});
it("disables voting when chain verification fails", async () => {
  h.read.mockRejectedValue(new Error("RPC unavailable")); await render();
  expect(container.textContent).toContain("RPC unavailable");
  expect(container.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
});
it("shows closed polls without a submit action", async () => {
  h.read.mockResolvedValue({ value: { ...poll, definition: { ...poll.definition, closes_at: "1" } }, now: String(Date.now()) }); await render();
  expect(container.textContent).toContain("Closed"); expect(container.querySelector("button")).toBeNull();
  expect(container.querySelector("time")?.getAttribute("datetime")).toBe(new Date(1).toISOString());
});

it("renders formatted questions and answers while submitting the same answer index", async () => {
  const formatted = { ...poll, definition: { ...poll.definition, question: "## **Choose a direction**", options: ["**Forward**", "*Back*"] } };
  h.read.mockResolvedValue({ value: formatted, now: String(Date.now()) }); await render();
  expect(container.querySelector(".poll-question h2 strong")?.textContent).toBe("Choose a direction");
  expect(container.querySelector(".poll-option-text strong")?.textContent).toBe("Forward");
  expect(container.querySelector(".poll-option-text em")?.textContent).toBe("Back");
  expect(container.querySelector("progress")?.getAttribute("aria-label")).toBe("Forward: 0 answers");
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(h.answer).toHaveBeenCalledWith({ actor: "alice", post_id: id, option: 0 });
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function hostedPost(question = "Which improvement first?") {
  const bytes = utf8(JSON.stringify({ question, options: ["Faster photos", "Faster polls"] }));
  return { bytes, value: { ...post, poll: { ...poll, definition: { ...poll.definition, question: contentReferenceUri(contentReference(bytes)), options: ["0", "1"] } } } };
}

it("never displays hosted references or numeric placeholder answers while wording loads", async () => {
  const { value, bytes } = hostedPost();
  const wording = deferred<Uint8Array>(), chain = deferred<PollView>();
  h.load.mockReturnValue(wording.promise); h.read.mockReturnValue(chain.promise);
  await act(async () => root.render(<PollCard post={value}/>));
  expect(container.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe("Loading poll");
  expect(container.textContent).not.toContain("osp:content:");
  expect(container.querySelector("input")).toBeNull();
  expect(h.load).toHaveBeenCalledTimes(1);
  expect(h.read).toHaveBeenCalledTimes(1);

  // Wording is useful before the slow ballot RPC, but cannot enable voting.
  await act(async () => wording.resolve(bytes));
  expect(container.textContent).toContain("Which improvement first?");
  expect(container.textContent).toContain("Faster photos");
  expect(container.querySelector("fieldset")?.disabled).toBe(false);
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  expect(container.querySelector("button")?.disabled).toBe(true);
  await act(async () => chain.resolve({ value: { ...poll, definition: { ...poll.definition, question: "Which improvement first?", options: ["Faster photos", "Faster polls"] } }, now: String(Date.now()) }));
  expect(container.querySelector("fieldset")?.disabled).toBe(false);
  expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  expect(container.querySelector("button")?.disabled).toBe(false);
});

it("shows immediate feedback and submits once even when the button receives two clicks before rendering", async () => {
  const preparing = deferred<unknown>(); h.answer.mockReturnValue(preparing.promise);
  await render();
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  await act(async () => { const button = container.querySelector<HTMLButtonElement>("button")!; button.click(); button.click(); });
  expect(h.answer).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("Preparing your answer");
  expect(container.textContent).toContain("Saving answer");
  await act(async () => preparing.resolve({ poll: true }));
  expect(h.submit).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("Your answer is confirmed");
});

it("keeps a confirmed answer selected and cannot resubmit it when totals refresh fails", async () => {
  await render();
  h.read.mockRejectedValue(new Error("Totals service offline"));
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(container.textContent).toContain("Answer confirmed");
  expect(container.textContent).not.toContain("Totals service offline");
  expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(h.submit).toHaveBeenCalledOnce();
});

it("retains the confirmed choice through stale result reads until the matching ballot arrives", async () => {
  vi.useFakeTimers(); await render();
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
  await act(async () => vi.advanceTimersByTime(15000));
  expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  h.read.mockResolvedValue({ value: poll, ballot: { option: 0 }, now: String(Date.now()) });
  await act(async () => vi.advanceTimersByTime(15000));
  expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
});

it("checks an unknown answer without resending it and only confirms after the receipt check", async () => {
  const transaction = { id: "uncertain-poll-transaction" };
  h.submit.mockRejectedValue(new Error("Awaiting confirmation", { cause: Object.assign(new Error("timeout"), { name: "TransactionOutcomeUnknownError", transaction }) }));
  h.check.mockResolvedValueOnce("pending").mockResolvedValueOnce("confirmed");
  await render();
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(container.querySelector("fieldset")?.disabled).toBe(true);
  expect(container.textContent).toContain("Confirmation is still pending");
  const check = () => [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Check status")!;
  await act(async () => check().click());
  expect(h.submit).toHaveBeenCalledOnce();
  expect(h.check).toHaveBeenCalledWith(expect.anything(), transaction);
  expect(container.textContent).toContain("has not been sent again");
  await act(async () => check().click());
  expect(container.textContent).toContain("Your answer is confirmed");
  expect(h.submit).toHaveBeenCalledOnce();
  expect(container.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
});

it("shows a readable failure instead of exposing the reference when hosted wording fails", async () => {
  const { value } = hostedPost();
  h.load.mockRejectedValue(new Error("Fingerprint mismatch")); h.read.mockReturnValue(new Promise(() => {}));
  await act(async () => root.render(<PollCard post={value}/>));
  expect(container.textContent).toContain("This poll's text could not be loaded.");
  expect(container.textContent).not.toContain("osp:content:");
  expect(container.querySelector("input")).toBeNull();
});

it("does not carry another poll's wording across an in-flight route change", async () => {
  await render();
  expect(container.textContent).toContain("Choose?");
  const { value } = hostedPost();
  h.read.mockReturnValue(new Promise(() => {})); h.load.mockReturnValue(new Promise(() => {}));
  await act(async () => root.render(<PollCard post={{ ...value, postId: toBase64url(new Uint8Array(32).fill(2)) }}/>));
  expect(container.textContent).not.toContain("Choose?");
  expect(container.textContent).not.toContain("osp:content:");
  expect(container.querySelector('[aria-label="Loading poll"]')).not.toBeNull();
});

it("closes at its deadline without a one-second render timer", async () => {
  vi.useFakeTimers();
  const closing = { ...poll, definition: { ...poll.definition, closes_at: String(Date.now() + 5000) } };
  h.read.mockResolvedValue({ value: closing, now: String(Date.now()) });
  await render();
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  expect(container.querySelector("button")?.disabled).toBe(false);
  // One result-refresh interval and one closing timer, regardless of time elapsed.
  expect(vi.getTimerCount()).toBe(2);
  await act(async () => vi.advanceTimersByTime(4999));
  expect(container.querySelector("button")?.disabled).toBe(false);
  await act(async () => vi.advanceTimersByTime(1));
  expect(container.textContent).toContain("Closed");
  expect(container.querySelector("button")).toBeNull();
  expect(vi.getTimerCount()).toBe(1);
});

it("does not overlap slow poll reads or refresh a hidden tab", async () => {
  vi.useFakeTimers();
  const pending = deferred<PollView>();
  h.read.mockReturnValue(pending.promise);
  const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  await render();
  await act(async () => vi.advanceTimersByTime(45000));
  expect(h.read).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve({ value: poll, now: String(Date.now()) }));
  visibility.mockReturnValue(true);
  await act(async () => vi.advanceTimersByTime(15000));
  expect(h.read).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue(false);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(h.read).toHaveBeenCalledTimes(2);
});

it.each(["success", "failure"])("ignores a previous poll's pending answer %s after navigation", async outcome => {
  const submitted = deferred<unknown>(), onChanged = vi.fn();
  h.submit.mockReturnValue(submitted.promise);
  await act(async () => root.render(<PollCard post={post} onChanged={onChanged}/>));
  await act(async () => container.querySelector<HTMLInputElement>("input")!.click());
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(h.submit).toHaveBeenCalledTimes(1);
  const next = { ...post, postId: toBase64url(new Uint8Array(32).fill(3)) };
  await act(async () => root.render(<PollCard post={next} onChanged={onChanged}/>));
  expect(container.querySelector("fieldset")?.disabled).toBe(false);
  await act(async () => container.querySelectorAll<HTMLInputElement>("input")[1]!.click());
  await act(async () => outcome === "success" ? submitted.resolve({}) : submitted.reject(new Error("Previous poll failed")));
  expect(container.querySelectorAll<HTMLInputElement>("input")[1]!.checked).toBe(true);
  expect(container.querySelector("button")?.disabled).toBe(false);
  expect(container.textContent).not.toContain("Previous poll failed");
  expect(h.read).toHaveBeenCalledTimes(2);
  expect(onChanged).not.toHaveBeenCalled();
});
