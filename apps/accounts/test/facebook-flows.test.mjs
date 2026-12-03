import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, cpSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import { Signer } from 'koilib';
import { createAccountServer } from '../src/server.mjs';

const ORIGIN = 'http://localhost:3000';
function identity() {
  const seed = randomBytes(32).toString('hex');
  return { version: 1, seed, keyVersion: 1, account: Signer.fromSeed(seed).getAddress() };
}
async function fixture(t, config = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'osp-facebook-test-'));
  let clock = Math.floor(Date.now()/1000)*1000 + 100;
  const calls = [], hooks = {};
  const cfg = { dataDir: dir, masterKey: 'ab'.repeat(32), webOrigin: ORIGIN, publicOrigin: 'http://localhost:8791',
    secureCookies: false, facebookAppId: '123456', facebookAppSecret: 'facebook-app-secret', ...config };
  const deps = { now: () => ++clock, verifyFacebook: async value => { calls.push(value); return hooks.verify ? hooks.verify(value) : JSON.parse(value.code); } };
  let service = await createAccountServer(cfg, deps), base;
  async function listen() { await new Promise(resolve => service.server.listen(0, '127.0.0.1', resolve)); base = `http://127.0.0.1:${service.server.address().port}/api/accounts`; }
  await listen();
  function client() {
    const cookies = new Map();
    return { cookies, async request(route, body, headers = {}, form = false) {
      const res = await fetch(base + route, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
        headers: { ...(form ? {} : {Origin: ORIGIN}), Cookie: [...cookies].map(([k,v]) => `${k}=${v}`).join('; '),
          ...(body === undefined ? {} : { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: form ? new URLSearchParams(body) : JSON.stringify(body) }) });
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
    const response = await c.request('/facebook/start', { mode, ...(account && {account}) });
    assert.equal(response.status, 200, JSON.stringify(response.body)); return response;
  }
  const callback = (flowId, claims={subject:'123',displayName:'Alice'}, c=api) => c.request('/facebook/callback?' + new URLSearchParams({ state: flowId, code: JSON.stringify(claims) }), undefined, { Origin: 'https://www.facebook.com' });
  async function ready(mode='create', c=api, account, claims) {
    const flow = (await start(mode,c,account)).body;
    const result = await callback(flow.flowId,claims,c);
    assert.equal(result.status,303,JSON.stringify(result.body)); return flow;
  }
  async function login(c=api, claims, mode='create') { const flow = await ready(mode,c,undefined,claims); return c.request('/facebook',{flowId:flow.flowId,create:mode==='create'}); }
  async function link(id,c=api,claims) { const flow=await ready('link',c,id.account,claims); return signed(id,'/facebook/link','link-facebook',{flowId:flow.flowId,identity:id},c); }
  function metaRequest(subject='123', issuedAt=Math.floor(clock/1000), extra={}) {
    const payload=Buffer.from(JSON.stringify({algorithm:'HMAC-SHA256',user_id:subject,issued_at:issuedAt,...extra})).toString('base64url');
    return createHmac('sha256',cfg.facebookAppSecret).update(payload).digest('base64url')+'.'+payload;
  }
  const notification=(raw,route='/facebook/data-deletion',c=api)=>c.request(route,{signed_request:raw},{},true);
  t.after(async()=> { await service.close(); rmSync(dir,{recursive:true,force:true}); });
  return {dir,api,client,calls,hooks,signed,start,callback,ready,login,link,metaRequest,notification,advance:ms=>clock+=ms,
    get db(){return service.db;}, async restart(changes={},before){await service.close();before?.();Object.assign(cfg,changes);service=await createAccountServer(cfg,deps);await listen();} };
}

test('Facebook requires both valid server credentials without disclosing them',async t=>{
  for(const config of [{facebookAppId:''},{facebookAppId:'not-an-id'},{facebookAppSecret:''}]) {
    const f=await fixture(t,config),result=await f.api.request('/config');assert.equal(result.body.facebookEnabled,false);
    assert.equal((await f.api.request('/facebook/start',{mode:'create'})).status,503);assert.ok(!JSON.stringify(result.body).includes('secret'));
  }
  const f=await fixture(t);assert.equal((await f.api.request('/config')).body.facebookEnabled,true);
});

test('Facebook code flow binds browser, minimal scope and fixed app redirect; no mutations before finish',async t=>{
  const f=await fixture(t),start=await f.start(),url=new URL(start.body.authorizationUrl);
  assert.equal(url.origin,'https://www.facebook.com');assert.equal(url.pathname,'/v27.0/dialog/oauth');
  assert.equal(url.searchParams.get('scope'),'public_profile');assert.equal(url.searchParams.get('response_type'),'code');
  assert.equal(url.searchParams.get('client_id'),'123456');assert.equal(url.searchParams.get('client_secret'),null);
  assert.equal(url.searchParams.get('redirect_uri'),'http://localhost:8791/api/accounts/facebook/callback');
  assert.equal(url.searchParams.get('state'),start.body.flowId);assert.match(start.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);
  assert.equal((await f.api.request('/facebook/status',{flowId:start.body.flowId})).body.status,'pending');
  assert.equal((await f.client().request('/facebook/status',{flowId:start.body.flowId})).status,400);
  assert.equal((await f.callback(start.body.flowId)).status,303);
  assert.equal(f.calls[0].appId,'123456');assert.equal(f.calls[0].redirectUri,url.searchParams.get('redirect_uri'));
  assert.equal((await f.api.request('/facebook/status',{flowId:start.body.flowId})).body.status,'ready');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,0);
  const done=await f.api.request('/facebook/done');assert.equal(done.headers.get('cache-control'),'no-store');assert.ok(done.headers.get('content-security-policy').includes("default-src 'none'"));
  const result=await f.api.request('/facebook',{flowId:start.body.flowId,create:true});assert.equal(result.status,200);
  assert.deepEqual(result.body.links.map(({id,...rest})=>rest),[{provider:'facebook',email:'',displayName:'Alice'}]);
  const stored=f.db.prepare("SELECT subject,verified_email FROM identities WHERE provider='facebook'").get();assert.equal(stored.subject,'123456:123');assert.equal(stored.verified_email,0);
  assert.equal((await f.api.request('/facebook',{flowId:start.body.flowId,create:true})).status,400);
});

test('Facebook stable app-scoped ID restores same wallet across devices; names never merge wallets',async t=>{
  const f=await fixture(t),first=await f.login();assert.equal(first.status,200);
  const other=f.client(),second=await f.login(other,{subject:'123',displayName:'Renamed'},'login');
  assert.deepEqual(second.body.identity,first.body.identity);assert.equal(second.body.links[0].displayName,'Renamed');
  assert.deepEqual((await other.request('/session')).body.identity,first.body.identity);
  const reused=await f.login(f.client(),{subject:'456',displayName:'Alice'});assert.notEqual(reused.body.account,first.body.account);
  const missing=await f.login(f.client(),{subject:'789'},'login');assert.equal(missing.status,401);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,2);
});

test('Facebook linking needs exact wallet intent and signature; occupied identities cannot move wallets',async t=>{
  const f=await fixture(t),id=identity(),other=identity(),flow=await f.ready('link',f.api,id.account);
  const payload={flowId:flow.flowId,identity:id};assert.equal((await f.api.request('/facebook/link',payload)).status,403);
  assert.equal((await f.signed(other,'/facebook/link','link-facebook',{...payload,identity:other})).status,403);
  const linked=await f.signed(id,'/facebook/link','link-facebook',payload);assert.equal(linked.status,200);assert.deepEqual(linked.body.identity,id);
  assert.equal((await f.link(other,f.client())).status,409);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,1);
  const loginIntent=await f.ready('login');assert.equal((await f.api.request('/facebook',{flowId:loginIntent.flowId,create:true})).status,403);
  assert.equal((await f.signed(id,'/facebook/link','link-facebook',{flowId:loginIntent.flowId,identity:id})).status,403);
});

test('Facebook rejects wrong browser, duplicate callback parameters, origin and concurrent replays',async t=>{
  const f=await fixture(t),flow=(await f.start()).body;
  assert.equal((await f.callback(flow.flowId,undefined,f.client())).status,400);assert.equal(f.calls.length,0);
  for(const query of ['state='+flow.flowId+'&state=duplicate&code=one','state='+flow.flowId+'&code=one&code=two','state='+flow.flowId+'&code=one&error=denied']) assert.equal((await f.api.request('/facebook/callback?'+query)).status,400);
  assert.equal((await f.api.request('/facebook/start',{mode:'create'},{Origin:'https://evil.test'})).status,403);
  assert.equal((await f.api.request('/facebook/callback',{state:flow.flowId,code:'one'},{Origin:'https://www.facebook.com'})).status,403);
  let release,entered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
  f.hooks.verify=async request=>{entered();await gate;return JSON.parse(request.code);};
  const first=f.callback(flow.flowId);await started;
  assert.equal((await f.callback(flow.flowId)).status,400);release();assert.equal((await first).status,303);assert.equal(f.calls.length,1);
  const results=await Promise.all([f.api.request('/facebook',{flowId:flow.flowId,create:true}),f.api.request('/facebook',{flowId:flow.flowId,create:true})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
});

test('Facebook denial, provider failure, cancel, expiration and malformed claims fail safely',async t=>{
  const f=await fixture(t),flow=(await f.start()).body;
  const denied=await f.api.request('/facebook/callback?'+new URLSearchParams({state:flow.flowId,error:'access_denied',error_description:'secret-provider-body'}));
  assert.equal(denied.status,303);assert.equal(f.calls.length,0);assert.ok(!JSON.stringify(denied).includes('secret-provider-body'));
  assert.equal((await f.api.request('/facebook/status',{flowId:flow.flowId})).body.status,'error');
  for(const claims of [null,{subject:123},{subject:'invalid'},{subject:'123',displayName:'bad\nname'}]) {
    const invalid=(await f.start()).body;f.hooks.verify=async()=>claims;
    assert.equal((await f.callback(invalid.flowId)).status,303);
    assert.equal((await f.api.request('/facebook/status',{flowId:invalid.flowId})).body.status,'error');
  }
  const failed=(await f.start()).body;f.hooks.verify=async()=>{throw Error('sensitive-provider-access-token');};
  await f.callback(failed.flowId);const status=await f.api.request('/facebook/status',{flowId:failed.flowId});assert.equal(status.body.status,'error');assert.ok(!JSON.stringify(status).includes('sensitive-provider'));
  const cancelled=(await f.start()).body;assert.equal((await f.api.request('/facebook/cancel',{flowId:cancelled.flowId})).status,200);assert.equal((await f.callback(cancelled.flowId)).status,400);
  const expired=(await f.start()).body;f.advance(600001);assert.equal((await f.callback(expired.flowId)).status,400);
  f.hooks.verify=undefined;const ready=await f.ready();f.advance(120001);assert.equal((await f.api.request('/facebook',{flowId:ready.flowId,create:true})).status,400);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounts').get().n,0);
});

test('starting a new Facebook request revokes old callbacks and never clobbers the new cookie',async t=>{
  const f=await fixture(t),first=(await f.start()).body;
  let release,entered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
  f.hooks.verify=async request=>{entered();await gate;return JSON.parse(request.code);};
  const delayed=f.callback(first.flowId);await started;const next=(await f.start()).body,cookie=f.api.cookies.get('osp_facebook');
  release();const old=await delayed;assert.equal(old.status,303);assert.equal(old.headers.get('set-cookie'),null);assert.equal(f.api.cookies.get('osp_facebook'),cookie);
  assert.equal((await f.api.request('/facebook/status',{flowId:first.flowId})).status,400);
  assert.equal((await f.api.request('/facebook/status',{flowId:next.flowId})).body.status,'pending');
});

test('Facebook flows survive restart but cannot cross app or origin configuration changes',async t=>{
  const f=await fixture(t),pending=(await f.start()).body;await f.restart();assert.equal((await f.callback(pending.flowId)).status,303);
  const first=await f.api.request('/facebook',{flowId:pending.flowId,create:true});assert.equal(first.status,200);
  const ready=await f.ready('login');await f.restart({facebookAppId:'999999'});
  assert.equal((await f.api.request('/facebook',{flowId:ready.flowId,create:false})).status,400);
  const next=await f.login();assert.equal(next.status,200);assert.notEqual(next.body.account,first.body.account);
  const bound=(await f.start()).body;await f.restart({webOrigin:'http://localhost:3001'});
  assert.equal((await f.callback(bound.flowId)).status,400);
});

test('Facebook final unlink removes keys and defeats ready or unknown pending logins after relinking',async t=>{
  const f=await fixture(t),id=identity();assert.equal((await f.link(id)).status,200);
  const readyClient=f.client(),ready=await f.ready('login',readyClient),pendingClient=f.client(),pending=(await f.start('login',pendingClient)).body;
  const removed=await f.signed(id,'/unlink','unlink',{account:id.account,identityId:'all',backupConfirmed:true});assert.equal(removed.body.hostedAccessRemoved,true);
  assert.equal((await f.api.request('/session')).status,401);assert.deepEqual(readdirSync(path.join(f.dir,'keys')),[]);
  assert.equal(Signer.fromSeed(id.seed).getAddress(),id.account);
  assert.equal((await f.link(id,f.client())).status,200);
  assert.equal((await readyClient.request('/facebook',{flowId:ready.flowId,create:false})).status,400);
  await f.callback(pending.flowId,undefined,pendingClient);assert.equal((await pendingClient.request('/facebook/status',{flowId:pending.flowId})).body.status,'error');
  assert.deepEqual((await f.login(f.client(),undefined,'login')).body.identity,id);
});

test('ready Facebook proof cannot use an identity newly linked by another browser',async t=>{
  const f=await fixture(t),old=f.client(),flow=await f.ready('create',old);
  const newlyLinked=await f.link(identity(),f.client());assert.equal(newlyLinked.status,200);
  assert.equal((await old.request('/facebook',{flowId:flow.flowId,create:true})).status,400);
});

test('Meta signed deletion removes final Facebook data and sessions with opaque readable receipt',async t=>{
  const f=await fixture(t),first=await f.login(),id=first.body.identity;f.advance(2000);
  const raw=f.metaRequest(),deleted=await f.notification(raw);
  assert.equal(deleted.status,200);assert.match(deleted.body.confirmation_code,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(deleted.body).includes(id.account));assert.ok(!JSON.stringify(deleted.body).includes('Alice'));
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM identities').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM identity_profiles').get().n,0);
  assert.equal((await f.api.request('/session')).status,401);assert.deepEqual(readdirSync(path.join(f.dir,'keys')),[]);
  const url=new URL(deleted.body.url),status=await f.client().request(url.pathname.replace('/api/accounts','')+url.search);
  assert.equal(status.status,200);assert.match(status.body,/Completed:/);assert.match(status.body,/does not delete/);
  assert.ok(!status.body.includes(id.account));assert.equal((await f.api.request('/facebook/deletion-status?code=bad')).status,404);
  assert.equal((await f.notification(raw)).body.confirmation_code,deleted.body.confirmation_code);
});

test('Meta deauthorization preserves other login identities and wallet recovery',async t=>{
  const f=await fixture(t),id=identity();await f.link(id);await f.link(id,f.client(),{subject:'456',displayName:'Other'});f.advance(2000);
  const result=await f.notification(f.metaRequest(),'/facebook/deauthorize');assert.equal(result.status,200);assert.deepEqual(result.body,{ok:true});
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM identities').get().n,1);assert.equal(readdirSync(path.join(f.dir,'keys')).length,1);
  assert.deepEqual((await f.login(f.client(),{subject:'456'},'login')).body.identity,id);
});

test('old or replayed Meta deletion cannot remove a newly relinked Facebook identity',async t=>{
  const f=await fixture(t),id=identity();await f.link(id);f.advance(2000);const old=f.metaRequest();
  assert.equal((await f.notification(old)).status,200);f.advance(2000);assert.equal((await f.link(id,f.client())).status,200);
  assert.equal((await f.notification(old)).status,200);assert.deepEqual((await f.login(f.client(),undefined,'login')).body.identity,id);
  const delayed=f.metaRequest('123',Math.floor((Date.now()-86400000)/1000));assert.equal((await f.notification(delayed)).status,200);
  assert.deepEqual((await f.login(f.client(),undefined,'login')).body.identity,id);
});

test('Meta deletion invalidates unknown-subject callback already exchanging without resurrecting access',async t=>{
  const f=await fixture(t);await f.login();const client=f.client(),flow=(await f.start('login',client)).body;
  let release,entered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
  f.hooks.verify=async request=>{entered();await gate;return JSON.parse(request.code);};
  const pending=f.callback(flow.flowId,undefined,client);await started;f.advance(2000);assert.equal((await f.notification(f.metaRequest())).status,200);
  release();assert.equal((await pending).status,303);assert.equal((await client.request('/facebook/status',{flowId:flow.flowId})).body.status,'error');
  assert.equal((await client.request('/facebook',{flowId:flow.flowId,create:false})).status,400);
});

test('Meta callbacks require exact form route and valid signed request without browser origin exceptions elsewhere',async t=>{
  const f=await fixture(t),before=await f.login();f.advance(2000);const raw=f.metaRequest();
  assert.equal((await f.api.request('/facebook/data-deletion',{signed_request:raw},{Origin:'https://www.facebook.com'})).status,415);
  assert.equal((await f.api.request('/facebook/start',{signed_request:raw},{},true)).status,403);
  assert.equal((await f.api.request('/facebook/data-deletion',[['signed_request',raw],['signed_request',raw]],{},true)).status,400);
  assert.equal((await f.notification('bad.signature')).status,400);
  assert.equal((await f.notification(raw.slice(1))).status,400);
  assert.deepEqual((await f.api.request('/session')).body.identity,before.body.identity);
  assert.equal((await f.notification(raw)).status,200);
});

test('Meta deletion remains revoked after restoring an older SQLite and key backup',async t=>{
  const f=await fixture(t),first=await f.login(),id=first.body.identity;
  const backup=mkdtempSync(path.join(os.tmpdir(),'osp-facebook-stale-'));t.after(()=>rmSync(backup,{recursive:true,force:true}));
  await f.restart({},()=>{cpSync(path.join(f.dir,'accounts.sqlite'),path.join(backup,'accounts.sqlite'));cpSync(path.join(f.dir,'keys'),path.join(backup,'keys'),{recursive:true});});
  f.advance(2000);const raw=f.metaRequest();assert.equal((await f.notification(raw)).status,200);
  await f.restart({},()=>{cpSync(path.join(backup,'accounts.sqlite'),path.join(f.dir,'accounts.sqlite'));cpSync(path.join(backup,'keys'),path.join(f.dir,'keys'),{recursive:true});});
  assert.equal((await f.api.request('/session')).status,401);assert.deepEqual(readdirSync(path.join(f.dir,'keys')),[]);
  f.advance(2000);assert.equal((await f.link(id,f.client())).status,200);assert.equal((await f.notification(raw)).status,200);
  assert.deepEqual((await f.login(f.client(),undefined,'login')).body.identity,id);
});

test('Facebook status polling does not consume the auth-attempt quota',async t=>{
  const f=await fixture(t),flow=(await f.start()).body;for(let i=0;i<35;i++) assert.equal((await f.api.request('/facebook/status',{flowId:flow.flowId})).status,200);
  assert.equal((await f.callback(flow.flowId)).status,303);assert.equal((await f.api.request('/facebook',{flowId:flow.flowId,create:true})).status,200);
});

test('first delayed Meta callback cannot erase a newer link created in the same signed second',async t=>{
  const f=await fixture(t),id=identity();await f.link(id);
  // The signed event precedes the link by less than one second. Its first
  // delivery must not be rounded forward over that newer authorization.
  const created=f.db.prepare("SELECT created FROM identities WHERE provider='facebook'").get().created;
  const signedSecond=Math.floor(created/1000);assert.ok(created>signedSecond*1000);
  const result=await f.notification(f.metaRequest('123',signedSecond));assert.equal(result.status,200);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM identities WHERE provider='facebook'").get().n,1);
  f.advance(2000);assert.deepEqual((await f.login(f.client(),undefined,'login')).body.identity,id);
});
