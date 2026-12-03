import { afterEach, expect, it, vi } from "vitest";
import type { IdentityRecord } from "@osp/sdk";
import type { Services } from "../api/services";
import { useAccount } from "./account";

afterEach(() => useAccount.getState().reset());
function fixture() {
  const get_identity = vi.fn().mockResolvedValue(undefined);
  const services = { protocol: { reads: { identity: { get_identity } } }, indexer: { configured: false } } as unknown as Services;
  return { services, get_identity };
}

it("keeps settled registration visible during a background recheck and deduplicates overlapping retries", async () => {
  const f = fixture();
  await useAccount.getState().check(f.services, "account");
  let finish!: (value: undefined) => void;
  f.get_identity.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const refresh = useAccount.getState().check(f.services, "account");
  expect(useAccount.getState()).toMatchObject({ registration: "unregistered", checking: true });
  expect(await useAccount.getState().check(f.services, "account")).toBe("unregistered");
  expect(f.get_identity).toHaveBeenCalledTimes(2);
  finish(undefined); await refresh;
  expect(useAccount.getState()).toMatchObject({ registration: "unregistered", checking: false });
});

it("does not undo a successful registration when an older empty-chain check completes", async () => {
  const f = fixture();
  let finish!: (value: undefined) => void;
  f.get_identity.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const check = useAccount.getState().check(f.services, "account");
  useAccount.getState().markRegistered("account");
  finish(undefined); await check;
  expect(useAccount.getState()).toMatchObject({ account: "account", registration: "registered", checking: false });
});

it("ignores an old network's answer after a forced same-account network change", async () => {
  const first = fixture(), second = fixture();
  let finish!: (value: { value: IdentityRecord }) => void;
  first.get_identity.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const old = useAccount.getState().check(first.services, "account");
  await useAccount.getState().check(second.services, "account", true);
  finish({ value: { account: "account" } as IdentityRecord }); await old;
  expect(useAccount.getState()).toMatchObject({ registration: "unregistered", checking: false, record: undefined });
});

it("does not restore a reset account from an in-flight lookup", async () => {
  const f = fixture();
  let finish!: (value: { value: IdentityRecord }) => void;
  f.get_identity.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const check = useAccount.getState().check(f.services, "account");
  useAccount.getState().reset();
  finish({ value: { account: "account" } as IdentityRecord }); await check;
  expect(useAccount.getState()).toMatchObject({ account: undefined, registration: "unknown", checking: false });
});
