import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { Signer } from 'koilib';
import { createAccountServer } from '../src/server.mjs';

const ORIGIN = 'http://localhost:3000';
function identity() {
  const seed = randomBytes(32).toString('hex');
  return { version: 1, seed, keyVersion: 1, account: Signer.fromSeed(seed).getAddress() };
}
async function fixture(t, config = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'osp-x-test-'));
  let clock = Date.now();
  const calls = [], hooks = {};
  const cfg = { dataDir: dir, masterKey: 'ab'.repeat(32), webOrigin: ORIGIN, publicOrigin: 'http://localhost:8791',
    secureCookies: false, xClientId: 'x-client', xClientSecret: 'x-client-secret', ...config };
  const deps = { now: () => ++clock, verifyX: async value => { calls.push(value); return hooks.verify ? hooks.verify(value) : JSON.parse(value.code); } };
  let service = await createAccountServer(cfg, deps), base;
  async function listen() { await new Promise(resolve => service.server.listen(0, '127.0.0.1', resolve)); base = `http://127.0.0.1:${service.server.address().port}/api/accounts`; }
  await listen();
  function client() {
    const cookies = new Map();
    return { cookies, async request(route, body, headers = {}) {
      const res = await fetch(base + route, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
        headers: { Origin: ORIGIN, Cookie: [...cookies].map(([k,v]) => `${k}=${v}`).join('; '),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      for (const value of res.headers.getSetCookie()) { const [k,v] = value.split(';')[0].split('='); if (v) cookies.set(k,v); else cookies.delete(k); }
      return { status: res.status, headers: res.headers, body: res.headers.get('content-type')?.includes('application/json') ? await res.json() : await res.text() };
    } };
  }
  const api = client();
  async function signed(id, route, action, payload, c=api) {
    const challenge = await c.request('/challenge', { account: id.account, action, payload });
    assert.equal(challenge.status, 200, JSON.stringify(challenge.body));
    const proof = { id: challenge.body.id, signature: Buffer.from(await Signer.fromSeed(id.seed).signMessage(challenge.body.message)).toString('base64url') };
    return c.request(route, { ...payload, proof });
  }
  async function start(mode='create', c=api, account) {
    const response = await c.request('/x/start', { mode, ...(account && {account}) });
    assert.equal(response.status, 200, JSON.stringify(response.body)); return response;
  }
  const callback = (flowId, claims={subject:'123',username:'alice'}, c=api) => c.request('/x/callback?' + new URLSearchParams({ state: flowId, code: JSON.stringify(claims) }), undefined, { Origin: 'https://x.com' });
  async function ready(mode='create', c=api, account, claims) {
    const flow = (await start(mode,c,account)).body;
    const result = await callback(flow.flowId,claims,c);
    assert.equal(result.status,303,JSON.stringify(result.body)); return flow;
  }
  async function login(c=api, claims, mode='create') { const flow = await ready(mode,c,undefined,claims); return c.request('/x',{flowId:flow.flowId,create:mode==='create'}); }
  async function link(id,c=api,claims) { const flow=await ready('link',c,id.account,claims); return signed(id,'/x/link','link-x',{flowId:flow.flowId,identity:id},c); }
  t.after(async()=> { await service.close(); rmSync(dir,{recursive:true,force:true}); });
  return {dir,api,client,calls,hooks,signed,start,callback,ready,login,link,advance:ms=>clock+=ms,
    get db(){return service.db;}, async restart(){await service.close();service=await createAccountServer(cfg,deps);await listen();} };
}

test('X configuration requires both server credentials and does not disclose them',async t=>{
  for(const config of [{xClientId:''},{xClientSecret:''}]) {
    const f=await fixture(t,config);const result=await f.api.request('/config');assert.equal(result.body.xEnabled,false);
    assert.equal((await f.api.request('/x/start',{mode:'create'})).status,503);assert.ok(!JSON.stringify(result.body).includes('secret'));
  }
  const f=await fixture(t);assert.equal((await f.api.request('/config')).body.xEnabled,true);
});

test('X uses browser-bound PKCE, limited scopes, and no identity mutation before consumption',async t=>{
  const f=await fixture(t),start=await f.start(),url=new URL(start.body.authorizationUrl);
  assert.equal(url.origin,'https://x.com');assert.equal(url.pathname,'/i/oauth2/authorize');
  assert.equal(url.searchParams.get('scope'),'tweet.read users.read');assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  assert.equal(url.searchParams.get('redirect_uri'),'http://localhost:8791/api/accounts/x/callback');
  assert.equal(url.searchParams.get('state'),start.body.flowId);assert.match(start.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);
  assert.equal((await f.api.request('/x/status',{flowId:start.body.flowId})).body.status,'pending');
  assert.equal((await f.client().request('/x/status',{flowId:start.body.flowId})).status,400);
  assert.equal((await f.callback(start.body.flowId)).status,303);
  assert.equal(createHash('sha256').update(f.calls[0].verifier).digest('base64url'),url.searchParams.get('code_challenge'));
  assert.equal((await f.api.request('/x/status',{flowId:start.body.flowId})).body.status,'ready');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,0);
  assert.equal((await f.api.request('/x/done')).headers.get('cache-control'),'no-store');
  const result=await f.api.request('/x',{flowId:start.body.flowId,create:true});assert.equal(result.status,200);
  assert.deepEqual(result.body.links.map(({id,...rest})=>rest),[{provider:'x',email:'',username:'alice'}]);
  assert.equal(f.db.prepare("SELECT verified_email FROM identities WHERE provider='x'").get().verified_email,0);
  assert.equal((await f.api.request('/x',{flowId:start.body.flowId,create:true})).status,400);
});

test('X login keeps the same wallet across devices and username changes; reused names do not merge',async t=>{
  const f=await fixture(t),first=await f.login();assert.equal(first.status,200);
  const other=f.client(),second=await f.login(other,{subject:'123',username:'renamed'},'login');
  assert.deepEqual(second.body.identity,first.body.identity);assert.equal(second.body.links[0].username,'renamed');
  assert.deepEqual((await other.request('/session')).body.identity,first.body.identity);
  const reused=await f.login(f.client(),{subject:'456',username:'alice'});assert.notEqual(reused.body.account,first.body.account);
  const missing=await f.login(f.client(),{subject:'789',username:'another'},'login');assert.equal(missing.status,401);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,2);
});

test('linking X requires exact wallet intent and signed approval, and rejects an occupied X identity',async t=>{
  const f=await fixture(t),id=identity(),other=identity(),flow=await f.ready('link',f.api,id.account);
  const payload={flowId:flow.flowId,identity:id};assert.equal((await f.api.request('/x/link',payload)).status,403);
  assert.equal((await f.signed(other,'/x/link','link-x',{...payload,identity:other})).status,403);
  const linked=await f.signed(id,'/x/link','link-x',payload);assert.equal(linked.status,200);assert.deepEqual(linked.body.identity,id);
  const conflict=await f.link(other,f.client());assert.equal(conflict.status,409);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,1);
  const loginIntent=await f.ready('login');assert.equal((await f.api.request('/x',{flowId:loginIntent.flowId,create:true})).status,403);
  assert.equal((await f.signed(id,'/x/link','link-x',{flowId:loginIntent.flowId,identity:id})).status,403);
});

test('X callback rejects missing browser binding, duplicate parameters, wrong methods, and parallel replay',async t=>{
  const f=await fixture(t),flow=(await f.start()).body;
  assert.equal((await f.callback(flow.flowId,undefined,f.client())).status,400);
  assert.equal(f.calls.length,0);
  assert.equal((await f.api.request('/x/callback?state='+flow.flowId+'&state=duplicate&code=one')).status,400);
  assert.equal((await f.api.request('/x/callback?state='+flow.flowId+'&code=one&code=two')).status,400);
  assert.equal((await f.api.request('/x/callback',{state:flow.flowId,code:'one'},{Origin:'https://x.com'})).status,403);
  let release,entered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
  f.hooks.verify=async request=>{entered();await gate;return JSON.parse(request.code);};
  const first=f.callback(flow.flowId);await started;
  assert.equal((await f.callback(flow.flowId)).status,400);release();assert.equal((await first).status,303);assert.equal(f.calls.length,1);
  const results=await Promise.all([f.api.request('/x',{flowId:flow.flowId,create:true}),f.api.request('/x',{flowId:flow.flowId,create:true})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,1);
});

test('X denial, provider failure, cancellation and expiration cannot create an account or leak credentials',async t=>{
  const f=await fixture(t),flow=(await f.start()).body;
  const denied=await f.api.request('/x/callback?'+new URLSearchParams({state:flow.flowId,error:'access_denied'}));
  assert.equal(denied.status,303);assert.equal(f.calls.length,0);assert.equal((await f.api.request('/x/status',{flowId:flow.flowId})).body.status,'error');
  const failed=(await f.start()).body;f.hooks.verify=async()=>{throw Error('sensitive-provider-access-token');};
  assert.equal((await f.callback(failed.flowId)).status,303);
  const status=await f.api.request('/x/status',{flowId:failed.flowId});assert.equal(status.body.status,'error');assert.ok(!JSON.stringify(status).includes('sensitive-provider'));
  const cancelled=(await f.start()).body;assert.equal((await f.api.request('/x/cancel',{flowId:cancelled.flowId})).status,200);
  assert.equal((await f.callback(cancelled.flowId)).status,400);
  const expired=(await f.start()).body;f.advance(600001);assert.equal((await f.callback(expired.flowId)).status,400);
  f.hooks.verify=undefined;const ready=await f.ready();f.advance(120001);assert.equal((await f.api.request('/x',{flowId:ready.flowId,create:true})).status,400);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,0);
});

test('unlinking X preserves independent recovery and invalidates pending callbacks, sessions, and keys',async t=>{
  const f=await fixture(t),id=identity(),first=await f.link(id);assert.equal(first.status,200);
  const pending=await f.start('link',f.api,id.account);
  let release,entered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
  f.hooks.verify=async request=>{entered();await gate;return JSON.parse(request.code);};
  const callback=f.callback(pending.body.flowId,{subject:'456',username:'next'});await started;
  const removed=await f.signed(id,'/unlink','unlink',{account:id.account,identityId:'all',backupConfirmed:true});assert.equal(removed.status,200);
  assert.equal(removed.body.hostedAccessRemoved,true);assert.equal((await f.api.request('/session')).status,401);
  release();assert.equal((await callback).status,303);
  assert.equal((await f.api.request('/x/status',{flowId:pending.body.flowId})).status,400);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM tokens').get().n,0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM identities').get().n,0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM identity_profiles').get().n,0);
  assert.deepEqual(readdirSync(path.join(f.dir,'keys')),[]);
  assert.equal(Signer.fromSeed(id.seed).getAddress(),id.account);
  f.hooks.verify=undefined;const relinked=await f.link(id);assert.deepEqual(relinked.body.identity,id);
  await f.restart();assert.deepEqual((await f.login(f.client(),undefined,'login')).body.identity,id);
});

test('X status polling does not consume the login-attempt quota',async t=>{
  const f=await fixture(t),flow=(await f.start()).body;
  for(let i=0;i<35;i++) assert.equal((await f.api.request('/x/status',{flowId:flow.flowId})).status,200);
  assert.equal((await f.callback(flow.flowId)).status,303);
  assert.equal((await f.api.request('/x',{flowId:flow.flowId,create:true})).status,200);
});

test('starting X again invalidates the earlier callback before it can replace the new cookie',async t=>{
  const f=await fixture(t),first=(await f.start()).body;
  let release,entered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
  f.hooks.verify=async request=>{entered();await gate;return JSON.parse(request.code);};
  const delayed=f.callback(first.flowId);await started;
  const next=(await f.start()).body,newCookie=f.api.cookies.get('osp_x');
  release();const old=await delayed;assert.equal(old.status,303);assert.equal(old.headers.get('set-cookie'),null);
  assert.equal(f.api.cookies.get('osp_x'),newCookie);
  assert.equal((await f.api.request('/x/status',{flowId:first.flowId})).status,400);
  assert.equal((await f.api.request('/x/status',{flowId:next.flowId})).body.status,'pending');
  f.hooks.verify=undefined;assert.equal((await f.callback(next.flowId)).status,303);
  assert.equal((await f.api.request('/x',{flowId:next.flowId,create:true})).status,200);
});
