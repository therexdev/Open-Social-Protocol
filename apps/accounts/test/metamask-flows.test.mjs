import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Wallet } from 'ethers';
import { Signer } from 'koilib';
import { createAccountServer } from '../src/server.mjs';

const ORIGIN = 'http://localhost:3000';
const wallet = new Wallet('0x' + '11'.repeat(32));
const otherWallet = new Wallet('0x' + '22'.repeat(32));

function identity() {
  const seed = randomBytes(32).toString('hex');
  return { version: 1, seed, keyVersion: 1, account: Signer.fromSeed(seed).getAddress() };
}

async function fixture(t, config = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'osp-metamask-test-'));
  let clock = Date.now();
  const cfg = { dataDir: dir, masterKey: 'ab'.repeat(32), webOrigin: ORIGIN,
    publicOrigin: 'http://localhost:8791', secureCookies: false, googleClientId: 'test-client', ...config };
  const deps = { now: () => ++clock, verifyGoogle: async credential => JSON.parse(credential) };
  let service = await createAccountServer(cfg, deps), base;
  async function listen() {
    await new Promise(resolve => service.server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${service.server.address().port}/api/accounts`;
  }
  await listen();
  function client() {
    const cookies = new Map();
    return { cookies, async request(route, body, headers = {}) {
      const res = await fetch(base + route, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
        headers: { Origin: ORIGIN, Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      for (const value of res.headers.getSetCookie()) {
        const [k, v] = value.split(';')[0].split('=');
        if (v) cookies.set(k, v); else cookies.delete(k);
      }
      return { status: res.status, headers: res.headers,
        body: res.headers.get('content-type')?.includes('application/json') ? await res.json() : await res.text() };
    } };
  }
  const api = client();
  async function signed(id, route, action, payload, c = api) {
    const challenge = await c.request('/challenge', { account: id.account, action, payload });
    assert.equal(challenge.status, 200, JSON.stringify(challenge.body));
    const proof = { id: challenge.body.id,
      signature: Buffer.from(await Signer.fromSeed(id.seed).signMessage(challenge.body.message)).toString('base64url') };
    return c.request(route, { ...payload, proof });
  }
  async function start(mode = 'create', c = api, account, ethWallet = wallet, overrides = {}) {
    const response = await c.request('/metamask/start', { mode, address: ethWallet.address,
      chainId: '0x1', ...(account && { account }), ...overrides });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return response;
  }
  async function ready(mode = 'create', c = api, account, ethWallet = wallet, overrides = {}) {
    const flow = (await start(mode, c, account, ethWallet, overrides)).body;
    return { ...flow, signature: await ethWallet.signMessage(flow.message) };
  }
  function finish(flow, c = api, create = true) {
    return c.request('/metamask', { flowId: flow.flowId, signature: flow.signature, create });
  }
  async function login(c = api, ethWallet = wallet, mode = 'create', overrides) {
    return finish(await ready(mode, c, undefined, ethWallet, overrides), c, mode === 'create');
  }
  async function link(id, c = api, ethWallet = wallet) {
    const flow = await ready('link', c, id.account, ethWallet);
    return signed(id, '/metamask/link', 'link-metamask', { flowId: flow.flowId, signature: flow.signature, identity: id }, c);
  }
  async function google(c = api, id) {
    const nonce = await c.request('/google/nonce', {});
    assert.equal(nonce.status, 200, JSON.stringify(nonce.body));
    const credential = JSON.stringify({ iss: 'accounts.google.com', aud: 'test-client', sub: 'google-subject',
      email: 'member@gmail.com', email_verified: true, exp: Math.floor(clock / 1000) + 3600, nonce: nonce.body.nonce });
    return id ? signed(id, '/google/link', 'link-google', { credential, identity: id }, c)
      : c.request('/google', { credential, create: false });
  }
  t.after(async () => { await service.close(); rmSync(dir, { recursive: true, force: true }); });
  return { dir, api, client, signed, start, ready, finish, login, link, google, advance: ms => clock += ms,
    get db() { return service.db; },
    async restart(beforeStart = () => {}, overrides = {}) {
      await service.close(); beforeStart(); Object.assign(cfg, overrides);
      service = await createAccountServer(cfg, deps); await listen();
    } };
}

test('MetaMask is available without provider credentials and can be disabled explicitly', async t => {
  const f = await fixture(t);
  assert.equal((await f.api.request('/config')).body.metamaskEnabled, true);
  const disabled = await fixture(t, { metamaskEnabled: false });
  assert.equal((await disabled.api.request('/config')).body.metamaskEnabled, false);
  for (const route of ['/metamask/start', '/metamask', '/metamask/link', '/metamask/cancel'])
    assert.equal((await disabled.api.request(route, {})).status, 503);
});

test('MetaMask returns a browser-bound SIWE challenge without creating an account before proof', async t => {
  const f = await fixture(t), start = await f.start(), flow = start.body;
  assert.match(flow.message, /^http:\/\/localhost:3000 wants you to sign in with your Ethereum account:\n/);
  assert.ok(flow.message.includes('\n' + wallet.address + '\n'));
  assert.ok(flow.message.includes('\nURI: http://localhost:3000/account-access\nVersion: 1\nChain ID: 1\n'));
  assert.match(flow.message, /\nNonce: [A-Za-z0-9]{8,}\nIssued At: /);
  assert.ok(flow.message.includes('\nExpiration Time: ' + new Date(flow.expiresAt).toISOString()));
  assert.equal(flow.address, wallet.address); assert.equal(flow.chainId, '1');
  assert.match(start.headers.get('set-cookie'), /osp_metamask=[^;]+;.*HttpOnly; SameSite=Lax/);
  assert.equal(start.headers.get('cache-control'), 'no-store');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 0);
  const result = await f.finish({ ...flow, signature: await wallet.signMessage(flow.message) });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(result.body.links.map(({ id, ...rest }) => rest),
    [{ provider: 'metamask', email: '', address: wallet.address }]);
  const stored = f.db.prepare("SELECT subject,verified_email,password_hash FROM identities WHERE provider='metamask'").get();
  assert.equal(stored.subject, wallet.address.toLowerCase()); assert.equal(stored.verified_email, 0);
  assert.equal(stored.password_hash, null);
  assert.notEqual(result.body.account, wallet.address);
  assert.equal(Signer.fromSeed(result.body.identity.seed).getAddress(), result.body.account);
});

test('MetaMask restores the same Koinos wallet across devices, address casing and Ethereum networks', async t => {
  const f = await fixture(t), first = await f.login();
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const other = f.client(), restored = await f.login(other, wallet, 'login', { address: wallet.address.toLowerCase(), chainId: '0x89' });
  assert.equal(restored.status, 200, JSON.stringify(restored.body));
  assert.deepEqual(restored.body.identity, first.body.identity);
  assert.deepEqual((await other.request('/session')).body.identity, first.body.identity);
  const another = await f.login(f.client(), otherWallet);
  assert.equal(another.status, 200); assert.notEqual(another.body.account, first.body.account);
  const notLinked = await f.login(f.client(), Wallet.createRandom(), 'login');
  assert.equal(notLinked.status, 401);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 2);
});

test('MetaMask requires the initiating browser and same site origin before consuming proof', async t => {
  const f = await fixture(t), flow = await f.ready();
  assert.equal((await f.finish(flow, f.client())).status, 400);
  const stolen = f.client(); stolen.cookies.set('osp_metamask', flow.flowId + '.forged-secret');
  assert.equal((await f.finish(flow, stolen)).status, 400);
  assert.equal((await f.api.request('/metamask', { flowId: flow.flowId, signature: flow.signature, create: true }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await f.finish(flow)).status, 200);
});

test('MetaMask verifies the stored message and rejects wrong signers and modified SIWE fields', async t => {
  const f = await fixture(t);
  const changes = [
    message => message.replace('localhost:3000', 'evil.example'),
    message => message.replace(/Nonce: [A-Za-z0-9]+/, 'Nonce: aaaaaaaaaaaaaaaa'),
    message => message.replace('Chain ID: 1', 'Chain ID: 137'),
    message => message.replace('Sign in to Open Social, or create an Open Social account and wallet if none is linked.', 'Authorize a different operation.'),
  ];
  for (const change of changes) {
    const flow = await f.ready(), message = change(flow.message);
    const result = await f.api.request('/metamask', { flowId: flow.flowId, signature: await wallet.signMessage(message), create: true, message });
    assert.equal(result.status, 401, JSON.stringify(result.body));
    assert.ok(!JSON.stringify(result.body).includes(flow.signature));
  }
  const flow = await f.ready();
  assert.equal((await f.finish({ ...flow, signature: await otherWallet.signMessage(flow.message) })).status, 401);
  assert.equal((await f.finish({ ...flow, signature: '0x' + 'ab'.repeat(96) })).status, 401);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 0);
});

test('MetaMask consumption is one use, including simultaneous submissions and replay after restart', async t => {
  const f = await fixture(t), flow = await f.ready(), savedCookie = f.api.cookies.get('osp_metamask');
  const results = await Promise.all([f.finish(flow), f.finish(flow)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 1);
  f.api.cookies.set('osp_metamask', savedCookie);
  assert.equal((await f.finish(flow)).status, 400);
  await f.restart(); f.api.cookies.set('osp_metamask', savedCookie);
  assert.equal((await f.finish(flow)).status, 400);
  const restored = await f.login(f.client(), wallet, 'login');
  assert.deepEqual(restored.body.identity, results.find(r => r.status === 200).body.identity);
});

test('MetaMask login, creation and linking intents cannot be swapped at completion', async t => {
  const f = await fixture(t), id = identity();
  const login = await f.ready('login');
  assert.equal((await f.finish(login, f.api, true)).status, 403);
  const create = await f.ready('create');
  assert.equal((await f.finish(create, f.api, false)).status, 403);
  assert.equal((await f.api.request('/metamask', { flowId: create.flowId, signature: create.signature, create: 'true' })).status, 403);
  const link = await f.ready('link', f.api, id.account);
  assert.equal((await f.finish(link)).status, 403);
  const forLogin = await f.ready('login');
  const asLink = await f.signed(id, '/metamask/link', 'link-metamask', { flowId: forLogin.flowId, signature: forLogin.signature, identity: id });
  assert.equal(asLink.status, 403);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 0);
});

test('MetaMask links an existing recovery wallet only with its exact fresh proof and rejects occupied identities', async t => {
  const f = await fixture(t), id = identity(), other = identity(), flow = await f.ready('link', f.api, id.account);
  const payload = { flowId: flow.flowId, signature: flow.signature, identity: id };
  assert.ok(flow.message.includes('Open Social wallet ' + id.account));
  assert.equal((await f.api.request('/metamask/link', payload)).status, 403);
  assert.equal((await f.signed(other, '/metamask/link', 'link-metamask', { ...payload, identity: other })).status, 403);
  const linked = await f.signed(id, '/metamask/link', 'link-metamask', payload);
  assert.equal(linked.status, 200, JSON.stringify(linked.body)); assert.deepEqual(linked.body.identity, id);
  const conflict = await f.link(other, f.client());
  assert.equal(conflict.status, 409); assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 1);
  assert.deepEqual((await f.login(f.client(), wallet, 'login')).body.identity, id);
});

test('MetaMask replacement, expiry and cancellation remove the ability to finish a challenge', async t => {
  const f = await fixture(t), first = await f.ready(), oldCookie = f.api.cookies.get('osp_metamask');
  const next = await f.ready(), newCookie = f.api.cookies.get('osp_metamask');
  f.api.cookies.set('osp_metamask', oldCookie); assert.equal((await f.finish(first)).status, 400);
  f.api.cookies.set('osp_metamask', newCookie);
  assert.equal((await f.client().request('/metamask/cancel', { flowId: next.flowId })).status, 400);
  assert.equal((await f.api.request('/metamask/cancel', { flowId: next.flowId })).status, 200);
  f.api.cookies.set('osp_metamask', newCookie); assert.equal((await f.finish(next)).status, 400);
  const expired = await f.ready(); f.advance(300001);
  assert.equal((await f.finish(expired)).status, 400);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 0);
});

test('MetaMask linking needs a new Koinos approval after a server restart', async t => {
  const f = await fixture(t), id = identity(), flow = await f.ready('link', f.api, id.account);
  const payload = { flowId: flow.flowId, signature: flow.signature, identity: id };
  const challenge = await f.api.request('/challenge', { account: id.account, action: 'link-metamask', payload });
  assert.equal(challenge.status, 200);
  const proof = { id: challenge.body.id,
    signature: Buffer.from(await Signer.fromSeed(id.seed).signMessage(challenge.body.message)).toString('base64url') };
  await f.restart();
  assert.equal((await f.api.request('/metamask/link', { ...payload, proof })).status, 403);
  const fresh = await f.link(id); assert.equal(fresh.status, 200); assert.deepEqual(fresh.body.identity, id);
});

test('unlinking the last MetaMask identity erases hosted access and invalidates pending login and link proofs', async t => {
  const f = await fixture(t), id = identity(), linked = await f.link(id);
  assert.equal(linked.status, 200);
  const device = f.client(), pendingLogin = await f.ready('login', device), loginCookie = device.cookies.get('osp_metamask');
  const linker = f.client(), pendingLink = await f.ready('link', linker, id.account, otherWallet);
  const unconfirmed = await f.signed(id, '/unlink', 'unlink', { account: id.account, identityId: 'all' });
  assert.equal(unconfirmed.status, 400);
  const removed = await f.signed(id, '/unlink', 'unlink', { account: id.account, identityId: 'all', backupConfirmed: true });
  assert.equal(removed.status, 200); assert.equal(removed.body.hostedAccessRemoved, true);
  assert.equal((await f.api.request('/session')).status, 401);
  for (const table of ['accounts', 'identities', 'sessions', 'tokens'])
    assert.equal(f.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0, table);
  assert.deepEqual(readdirSync(path.join(f.dir, 'keys')), []);
  assert.equal(Signer.fromSeed(id.seed).getAddress(), id.account);
  assert.equal((await f.finish(pendingLogin, device, false)).status, 400);
  assert.equal((await f.signed(id, '/metamask/link', 'link-metamask',
    { flowId: pendingLink.flowId, signature: pendingLink.signature, identity: id }, linker)).status, 400);
  const relinked = await f.link(id, f.client()); assert.equal(relinked.status, 200); assert.deepEqual(relinked.body.identity, id);
  device.cookies.set('osp_metamask', loginCookie);
  assert.equal((await f.finish(pendingLogin, device, false)).status, 400);
  assert.deepEqual((await f.login(f.client(), wallet, 'login')).body.identity, id);
});

test('a challenge for an unlinked Ethereum identity cannot access an account linked after it was issued', async t => {
  const f = await fixture(t), staleDevice = f.client(), stale = await f.ready('create', staleDevice);
  const id = identity(); assert.equal((await f.link(id)).status, 200);
  assert.equal((await f.finish(stale, staleDevice)).status, 400);
  assert.deepEqual((await f.login(f.client(), wallet, 'login')).body.identity, id);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 1);
});

test('Google and MetaMask may share a wallet, and removing MetaMask preserves Google recovery', async t => {
  const f = await fixture(t), id = identity();
  assert.equal((await f.google(f.api, id)).status, 200);
  const linked = await f.link(id);
  assert.equal(linked.status, 200); assert.deepEqual(linked.body.identity, id);
  assert.deepEqual(linked.body.links.map(x => x.provider).sort(), ['google', 'metamask']);
  const meta = linked.body.links.find(x => x.provider === 'metamask');
  const removed = await f.signed(id, '/unlink', 'unlink', { account: id.account, identityId: meta.id, backupConfirmed: true });
  assert.equal(removed.status, 200); assert.equal(removed.body.hostedAccessRemoved, false);
  assert.equal((await f.login(f.client(), wallet, 'login')).status, 401);
  assert.deepEqual((await f.google(f.client())).body.identity, id);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM identities WHERE provider='metamask'").get().n, 0);
  assert.equal(readdirSync(path.join(f.dir, 'keys')).length, 1);
});

test('malformed starts and cancellation of an older MetaMask flow do not replace the current browser cookie', async t => {
  const f = await fixture(t), first = await f.ready(), firstCookie = f.api.cookies.get('osp_metamask');
  const invalid = await f.api.request('/metamask/start', { mode: 'link', address: wallet.address, chainId: '0x1' });
  assert.equal(invalid.status, 400); assert.equal(invalid.headers.get('set-cookie'), null);
  assert.equal(f.api.cookies.get('osp_metamask'), firstCookie);
  const current = await f.ready(), currentCookie = f.api.cookies.get('osp_metamask');
  const stale = await f.api.request('/metamask/cancel', { flowId: first.flowId });
  assert.equal(stale.status, 400); assert.equal(stale.headers.get('set-cookie'), null);
  assert.equal(f.api.cookies.get('osp_metamask'), currentCookie);
  assert.equal((await f.finish(current)).status, 200);
});

test('an unconsumed MetaMask signature survives restart only for its configured frontend origin', async t => {
  const f = await fixture(t), pending = await f.ready();
  await f.restart(); assert.equal((await f.finish(pending)).status, 200);
  const stale = await f.ready('login');
  const newOrigin = 'http://localhost:3001';
  await f.restart(undefined, { webOrigin: newOrigin });
  const changed = await f.api.request('/metamask', {
    flowId: stale.flowId, signature: stale.signature, create: false,
  }, { Origin: newOrigin });
  assert.equal(changed.status, 400);
});

test('restoring a stale MetaMask database cannot restore unlinked access or an old signed login', async t => {
  const f = await fixture(t), id = identity();
  assert.equal((await f.link(id)).status, 200);
  const device = f.client(), pending = await f.ready('login', device);
  f.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const database = readFileSync(path.join(f.dir, 'accounts.sqlite'));
  const keys = readdirSync(path.join(f.dir, 'keys')).map(name => [name, readFileSync(path.join(f.dir, 'keys', name))]);
  const removed = await f.signed(id, '/unlink', 'unlink', { account: id.account, identityId: 'all', backupConfirmed: true });
  assert.equal(removed.status, 200);
  await f.restart(() => {
    writeFileSync(path.join(f.dir, 'accounts.sqlite'), database);
    for (const [name, bytes] of keys) writeFileSync(path.join(f.dir, 'keys', name), bytes);
  });
  assert.equal((await f.api.request('/session')).status, 401);
  assert.equal((await f.finish(pending, device, false)).status, 400);
  assert.equal((await f.login(f.client(), wallet, 'login')).status, 401);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 0);
  assert.deepEqual(readdirSync(path.join(f.dir, 'keys')), []);
});
