import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Link, MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KaiProvider, useKai } from "./useKai";

const h = vi.hoisted(() => ({ session: {} as object, protocol: {}, create: vi.fn() }));
vi.mock("../session", () => ({ useSession: () => h.session }));
vi.mock("../../api/services", () => ({ useServices: () => ({ protocol: h.protocol }) }));
vi.mock("./client", () => ({ KaiClient: { create: h.create } }));
let root: Root, box: HTMLDivElement;
beforeEach(() => { vi.clearAllMocks(); h.session = {}; box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); });
function Page({ name }: { name: string }) {
  const { overview, loading, error } = useKai();
  return <><h1>{name}</h1><p>{loading ? "Loading" : overview?.credits.available || error}</p><Link to={name === "KAI" ? "/account" : "/kai"}>Switch</Link></>;
}
const app = () => <MemoryRouter initialEntries={["/kai"]}><Routes>
  <Route element={<KaiProvider><Outlet/></KaiProvider>}><Route path="/kai" element={<Page name="KAI"/>}/><Route path="/account" element={<Page name="Account"/>}/></Route>
</Routes></MemoryRouter>;

it("shares an in-flight account load and its result between KAI and memberships", async () => {
  let finish!: (value: unknown) => void;
  const client = { session: h.session, protocol: h.protocol, overview: vi.fn(() => new Promise(resolve => { finish = resolve; })), close: vi.fn(),syncChats:vi.fn().mockResolvedValue(undefined) };
  h.create.mockResolvedValue(client); await act(async () => root.render(app()));
  await act(async () => box.querySelector("a")!.click()); expect(box.querySelector("h1")!.textContent).toBe("Account");
  expect(h.create).toHaveBeenCalledTimes(1); expect(client.overview).toHaveBeenCalledTimes(1); expect(client.close).not.toHaveBeenCalled();
  await act(async () => finish({ credits: { available: "1500" } })); expect(box.textContent).toContain("1500");
  await act(async () => box.querySelector("a")!.click()); expect(box.querySelector("h1")!.textContent).toBe("KAI");
  expect(box.textContent).toContain("1500"); expect(client.overview).toHaveBeenCalledTimes(1);
});

it("discards the old account view and ignores its late response after the session changes", async () => {
  let finish!: (value: unknown) => void;
  const old = { session: h.session, protocol: h.protocol, overview: vi.fn(() => new Promise(resolve => { finish = resolve; })), close: vi.fn(),syncChats:vi.fn().mockResolvedValue(undefined) };
  h.create.mockResolvedValueOnce(old); await act(async () => root.render(app()));
  h.session = {};
  const next = { session: h.session, protocol: h.protocol, overview: vi.fn().mockResolvedValue({ credits: { available: "22" } }), close: vi.fn(),syncChats:vi.fn().mockResolvedValue(undefined) };
  h.create.mockResolvedValueOnce(next); await act(async () => root.render(app()));
  expect(old.close).toHaveBeenCalledTimes(1); expect(box.textContent).toContain("22");
  await act(async () => finish({ credits: { available: "99999" } }));
  expect(box.textContent).not.toContain("99999"); expect(box.textContent).toContain("22");
});

it("keeps ordinary feed browsing offline from KAI until requested, then retains the client when its panel closes", async () => {
  const client = { session: h.session, protocol: h.protocol, overview: vi.fn().mockResolvedValue({ credits: { available: "22" } }), close: vi.fn(), syncChats: vi.fn().mockResolvedValue(undefined) };
  h.create.mockResolvedValue(client);
  const render = (enabled: boolean) => root.render(<MemoryRouter><KaiProvider enabled={enabled}><Page name="Feed"/></KaiProvider></MemoryRouter>);
  await act(async () => render(false)); expect(h.create).not.toHaveBeenCalled();
  await act(async () => render(true)); expect(h.create).toHaveBeenCalledTimes(1);
  await act(async () => render(false)); expect(client.close).not.toHaveBeenCalled();
  expect(box.textContent).toContain("22");
});

it("recovers a failed first connection when the browser comes back online", async () => {
  const client = { session: h.session, protocol: h.protocol, overview: vi.fn().mockRejectedValueOnce(new Error("Could not connect")).mockResolvedValue({ credits: { available: "17.5" } }), close: vi.fn(), syncChats: vi.fn().mockResolvedValue(undefined) };
  h.create.mockResolvedValue(client);
  await act(async () => root.render(app()));
  expect(box.textContent).toContain("Could not connect");
  expect(client.overview).toHaveBeenCalledTimes(1);
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(box.textContent).toContain("17.5");
  expect(box.textContent).not.toContain("Could not connect");
});

it("refreshes model availability while KAI is visible, without reloading or overlapping reads", async () => {
  vi.useFakeTimers();
  try {
    let finish!: (value: unknown) => void;
    const client = { session: h.session, protocol: h.protocol, overview: vi.fn().mockResolvedValueOnce({ credits: { available: "0" } }).mockImplementation(() => new Promise(resolve => { finish = resolve; })), close: vi.fn(), syncChats: vi.fn().mockResolvedValue(undefined) };
    h.create.mockResolvedValue(client); await act(async () => root.render(app()));
    await act(async () => vi.advanceTimersByTime(30_000));
    expect(client.overview).toHaveBeenCalledTimes(2);
    await act(async () => { vi.advanceTimersByTime(60_000); window.dispatchEvent(new Event("focus")); });
    expect(client.overview).toHaveBeenCalledTimes(2);
    await act(async () => finish({ credits: { available: "35" } }));
    expect(box.textContent).toContain("35");
  } finally { vi.useRealTimers(); }
});
