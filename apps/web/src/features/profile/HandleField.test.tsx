import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { addressToBytes, concat, NICKNAME_ENTRIES, NICKNAMES_CHAIN_ID, NICKNAMES_MAINNET, ProtocolClient, Signer, toBase64url, utf8 } from "@osp/sdk";
import { fixtureDeployment } from "../../testing/fixtures";
import { BrowserRpcProvider } from "../../api/rpcProvider";
import { HandleField } from "./HandleField";

const account = Signer.fromSeed("handle-field-account").getAddress();
const other = Signer.fromSeed("handle-field-other").getAddress();
const handle = "fresh-name";
const encodedText = (text: string) => toBase64url(concat(Uint8Array.of(10, utf8(text).length), utf8(text)));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it.each([
  { state: "available", message: "Available. It will be registered when you save.", invalid: false },
  { state: "taken", message: "This handle is already registered to another account.", invalid: true },
  { state: "unconfirmed", message: "Handle availability could not be confirmed.", invalid: true },
  { state: "offline", message: "The network is busy or temporarily unavailable.", invalid: true },
])("checks a typed handle through the browser RPC transport ($state)", async ({ state, message, invalid }) => {
  vi.useFakeTimers();
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { method, params } = JSON.parse(init.body as string);
    const reply = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
    if (method === "chain.get_chain_id") return reply({ chain_id: NICKNAMES_CHAIN_ID });
    expect(method).toBe("chain.read_contract");
    expect(params.contract_id).toBe(NICKNAMES_MAINNET);
    expect(params.args).toBe(encodedText(handle));
    if (state === "taken" && [NICKNAME_ENTRIES.owner, NICKNAME_ENTRIES.address].includes(params.entry_point)) {
      return reply({ result: toBase64url(concat(Uint8Array.of(10, 25), addressToBytes(other))) });
    }
    // Replay the exact successful empty owner response returned by mainnet.
    if (params.entry_point === NICKNAME_ENTRIES.owner) return reply({});
    expect(params.entry_point).toBe(NICKNAME_ENTRIES.available);
    if (state === "offline") return new Response("unavailable", { status: 503 });
    return reply(state === "available" ? { result: encodedText(`@${handle} is available`) } : {});
  });
  vi.stubGlobal("fetch", fetch);
  const deployment = { ...fixtureDeployment(), network: "mainnet", chainId: NICKNAMES_CHAIN_ID };
  const client = new ProtocolClient({ deployment, rpc: new BrowserRpcProvider([`https://handle-${state}.test`], NICKNAMES_CHAIN_ID) });
  function Field() {
    const [value, setValue] = useState("");
    return <HandleField client={client} account={account} value={value} onChange={setValue}/>;
  }
  const box = document.createElement("div"), root = createRoot(box);
  try {
    await act(async () => root.render(<Field/>));
    const input = box.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "@Fresh-Name");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.value).toBe(handle);
    expect(box.textContent).toContain("Checking handle…");
    await act(async () => vi.runAllTimersAsync());
    expect(box.textContent).toContain(message);
    expect(input.getAttribute("aria-invalid")).toBe(String(invalid));
    if (invalid) expect(box.textContent).not.toContain("Available. It will be registered");
    const entries = fetch.mock.calls.map(([, init]) => JSON.parse(init.body as string))
      .filter(call => call.method === "chain.read_contract").map(call => call.params.entry_point);
    expect(entries).toEqual([NICKNAME_ENTRIES.owner, state === "taken" ? NICKNAME_ENTRIES.address : NICKNAME_ENTRIES.available]);
  } finally {
    await act(async () => root.unmount());
  }
});
