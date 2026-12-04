import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { RpcUnavailableError } from "../../api/rpcProvider";
import { ProfileUrl } from "./ProfileUrl";
import { resolveProfileHandle } from "./profileHandle";
import { copyText } from "../../util/clipboard";

const account = "1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4";
const mocks = vi.hoisted(() => ({ protocol: {} }));
vi.mock("../../api/services", () => ({ useServices: () => ({ protocol: mocks.protocol }) }));
vi.mock("./profileHandle", async original => ({ ...await original<typeof import("./profileHandle")>(), resolveProfileHandle: vi.fn() }));
vi.mock("../../util/clipboard", () => ({ copyText: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../../stores/toasts", () => ({ toast: vi.fn() }));
let root: Root, box: HTMLDivElement;
afterEach(async () => { await act(async () => root?.unmount()); vi.resetAllMocks(); vi.useRealTimers(); });
function Location() {
  const location = useLocation(), navigate = useNavigate();
  return <><output>{location.pathname}{location.search}{location.hash}</output><button onClick={() => navigate(-1)}>Back</button></>;
}
async function mount(path = `/u/${account}`, props: { handle?: string; resolvedHandle?: string; editing?: boolean } = {}) {
  box = document.createElement("div"); root = createRoot(box);
  await act(async () => root.render(<MemoryRouter initialEntries={["/before", path]} initialIndex={1}>
    <ProfileUrl account={account} {...props}/><Location/>
  </MemoryRouter>));
}
const path = () => box.querySelector("output")!.textContent;
async function copiedText() {
  const handle = box.querySelector<HTMLButtonElement>(".profile-copy-link")!;
  expect(handle.textContent).toBe("@ogrex");
  await act(async () => handle.click());
  return vi.mocked(copyText).mock.calls.at(-1)?.[0];
}

it.each(["", "/"])("redirects an address with no cached handle, retaining its tab and fragment (%s)", async slash => {
  vi.mocked(resolveProfileHandle).mockResolvedValue("ogrex");
  await mount(`/u/${account}${slash}?tab=music#track`);
  expect(resolveProfileHandle).toHaveBeenCalledExactlyOnceWith(mocks.protocol, account);
  expect(path()).toBe("/@ogrex?tab=music#track");
  expect(await copiedText()).toBe(`${window.location.origin}/@ogrex`);
  await act(async () => Array.from(box.querySelectorAll("button")).find(b => b.textContent === "Back")!.click());
  expect(path()).toBe("/before");
});
it("uses the current saved handle instead of a stale indexed handle", async () => {
  vi.mocked(resolveProfileHandle).mockResolvedValue("ogrex");
  await mount(`/u/${account}`, { handle: "old-handle" });
  expect(path()).toBe("/@ogrex");
});
it("retains the address if the selected handle is absent or no longer owned", async () => {
  vi.mocked(resolveProfileHandle).mockResolvedValue(undefined);
  await mount(`/u/${account}`, { handle: "old-handle" });
  expect(path()).toBe(`/u/${account}`);
  expect(box.querySelector(".profile-copy-link")).toBeNull();
});
it("retries a temporary RPC failure after its cooldown and then redirects", async () => {
  vi.useFakeTimers();
  vi.mocked(resolveProfileHandle).mockRejectedValueOnce(new RpcUnavailableError(Date.now() + 5000)).mockResolvedValue("ogrex");
  await mount(); expect(path()).toBe(`/u/${account}`);
  await act(async () => vi.advanceTimersByTimeAsync(4999));
  expect(resolveProfileHandle).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(path()).toBe("/@ogrex");
  expect(resolveProfileHandle).toHaveBeenCalledTimes(2);
});
it("bounds background retries and tries again when the tab regains focus", async () => {
  vi.useFakeTimers();
  vi.mocked(resolveProfileHandle).mockRejectedValue(Error("offline"));
  await mount(); await act(async () => vi.runAllTimersAsync());
  expect(resolveProfileHandle).toHaveBeenCalledTimes(3);
  expect(path()).toBe(`/u/${account}`);
  vi.mocked(resolveProfileHandle).mockResolvedValue("ogrex");
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(path()).toBe("/@ogrex");
});
it("reuses a handle route's verification and canonicalizes its spelling", async () => {
  await mount("/@OGREX?tab=videos", { resolvedHandle: "ogrex" });
  expect(path()).toBe("/@ogrex?tab=videos");
  expect(resolveProfileHandle).not.toHaveBeenCalled();
});
it("does not navigate away while the profile editor is open even when a delayed handle check completes", async () => {
  let finish!: (handle: string) => void;
  vi.mocked(resolveProfileHandle).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await mount(`/u/${account}`, { editing: true });
  await act(async () => finish("ogrex"));
  expect(path()).toBe(`/u/${account}`);
  expect(await copiedText()).toBe(`${window.location.origin}/@ogrex`);
});
it("does not carry a prior client's verified handle into a new network while its check is pending", async () => {
  vi.mocked(resolveProfileHandle).mockResolvedValue("ogrex");
  await mount(`/u/${account}`, { editing: true });
  expect(path()).toBe(`/u/${account}`);
  mocks.protocol = {};
  vi.mocked(resolveProfileHandle).mockImplementation(() => new Promise(() => {}));
  await act(async () => root.render(<MemoryRouter initialEntries={["/before", `/u/${account}`]} initialIndex={1}>
    <ProfileUrl account={account}/><Location/>
  </MemoryRouter>));
  expect(path()).toBe(`/u/${account}`);
  expect(box.querySelector(".profile-copy-link")).toBeNull();
});
