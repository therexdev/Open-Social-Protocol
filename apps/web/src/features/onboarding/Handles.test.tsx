import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProtocolClient, Signer, NICKNAMES_CHAIN_ID, NICKNAME_ENTRIES, concat, utf8, decodeNicknameMint, addressToBytes } from "@osp/sdk";
import { fakeProvider, fixtureDeployment } from "../../testing/fixtures";
import { parseProfileUri } from "../../api/profiles";
import { RegisterStep } from "./OnboardingPage";
import { submitAction } from "../../tx/submit";

const mocks = vi.hoisted(() => ({ session: undefined as any, services: undefined as any, mark: vi.fn() }));
vi.mock("../../api/services", () => ({ useServices: () => mocks.services }));
vi.mock("../../vault/context", () => ({ useVault: (select: any) => select({ session: mocks.session }), useVaultStore: () => ({ getState: () => ({ session: mocks.session }) }) }));
vi.mock("../../stores/settings", () => ({ useSettings: (select: any) => select({ payment: "sponsor-only" }) }));
vi.mock("../../stores/account", () => ({ useAccount: (select: any) => select({ markRegistered: mocks.mark }) }));
vi.mock("../../tx/submit", () => ({ submitAction: vi.fn() }));
const signer = Signer.fromSeed("signup-handle"), account = signer.getAddress();
let root: Root, box: HTMLDivElement, done = vi.fn<() => void>(), taken = false;
beforeEach(async () => {
  vi.clearAllMocks(); taken = false; done = vi.fn();
  mocks.session = { identity: { account, signer, encryption: { publicKey: new Uint8Array(32).fill(1), keyVersion: 1 } } };
  const provider = fakeProvider({ chainId: NICKNAMES_CHAIN_ID, onRead: op => {
    if (op.entry_point === NICKNAME_ENTRIES.owner) return taken ? concat(Uint8Array.of(10, 25), addressToBytes(Signer.fromSeed("taken").getAddress())) : new Uint8Array();
    if (op.entry_point === NICKNAME_ENTRIES.address) return concat(Uint8Array.of(10, 25), addressToBytes(account));
    if (op.entry_point === NICKNAME_ENTRIES.available) { const message = utf8("@mike-milas is available"); return concat(Uint8Array.of(10, message.length), message); }
    throw Error("unexpected read");
  } });
  mocks.services = { protocol: new ProtocolClient({ deployment: { ...fixtureDeployment(), network: "mainnet", chainId: NICKNAMES_CHAIN_ID }, rpc: provider }),
    resolved: { deployed: true, sponsorUrls: ["https://sponsor.test"] }, indexer: { configured: true } };
  box = document.createElement("div"); root = createRoot(box);
  await act(async () => root.render(<RegisterStep onDone={done}/>));
});
afterEach(async () => { await act(async () => root.unmount()); });
async function input(label: string, value: string) {
  const field = [...box.querySelectorAll("label")].find(node => node.textContent?.startsWith(label))!;
  const node = [...box.querySelectorAll<HTMLInputElement>("input")].find(input => input.id === field.htmlFor)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function save() { await act(async () => box.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); }
it("keeps signup optional and address-based without a handle", async () => {
  await input("Display name", "Mike Milas"); await save();
  const operations = vi.mocked(submitAction).mock.calls[0]![1];
  expect(operations).toHaveLength(1);
  const registration = mocks.services.protocol.contracts.decodeOperation(operations[0]);
  expect(parseProfileUri(registration.args.profile_uri)).toMatchObject({ display_name: "Mike Milas" });
  expect(mocks.mark).toHaveBeenCalledWith(account); expect(done).toHaveBeenCalled();
});
it("registers the normalized handle and independent display name atomically", async () => {
  await input("Display name", "Mike Milas"); await input("Custom handle", "@Mike-Milas"); await save();
  const operations = vi.mocked(submitAction).mock.calls[0]![1];
  expect(operations).toHaveLength(2);
  expect(decodeNicknameMint(operations[0]!.call_contract!.args!)).toEqual({ account, handle: "mike-milas" });
  const registration = mocks.services.protocol.contracts.decodeOperation(operations[1]);
  expect(parseProfileUri(registration.args.profile_uri)).toMatchObject({ display_name: "Mike Milas", handle: "mike-milas" });
  expect(done).toHaveBeenCalledTimes(1);
});
it("does not partially register an account when the requested handle is taken", async () => {
  taken = true; await input("Custom handle", "mike-milas"); await save();
  expect(submitAction).not.toHaveBeenCalled(); expect(mocks.mark).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  expect(box.textContent).toContain("already registered");
});

it.each(["navigation", "account switch"])("ignores a late registration confirmation after %s", async reason => {
  let finish!: (value: Awaited<ReturnType<typeof submitAction>>) => void;
  vi.mocked(submitAction).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await save();
  expect(submitAction).toHaveBeenCalledTimes(1);
  if (reason === "navigation") await act(async () => root.render(<p>Another page</p>));
  else mocks.session = { identity: { account: "another-account" } };
  await act(async () => finish({} as Awaited<ReturnType<typeof submitAction>>));
  expect(mocks.mark).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
});
