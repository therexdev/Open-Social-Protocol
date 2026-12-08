#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync,statSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
const payload=resolve(process.argv[2]||'../deliverables/members-server-0.17.0');
for(const line of readFileSync(join(payload,'SHA256SUMS'),'utf8').trim().split('\n')){
 const [expected,file]=line.split('  ');assert.equal(createHash('sha256').update(readFileSync(join(payload,file))).digest('hex'),expected,`Payload integrity: ${file}`);
}
const root=mkdtempSync(join(tmpdir(),'osp-package-smoke-'));let child;
try{
 const keyDir=join(root,'keys');mkdirSync(keyDir,{mode:0o700});const key=join(keyDir,'quote.wif');
 const signer=execFileSync(process.execPath,[join(payload,'generate-quote-key.mjs'),key],{encoding:'utf8'}).trim(),before=readFileSync(key);
 assert.match(signer,/^1[1-9A-HJ-NP-Za-km-z]{25,34}$/);assert.equal(statSync(key).mode&0o777,0o600);
 assert.equal(execFileSync(process.execPath,[join(payload,'generate-quote-key.mjs'),key],{encoding:'utf8'}).trim(),signer);assert(readFileSync(key).equals(before));
 chmodSync(key,0o644);assert.throws(()=>execFileSync(process.execPath,[join(payload,'generate-quote-key.mjs'),key],{stdio:'ignore'}));chmodSync(key,0o600);
 const preload=join(root,'offline.mjs');writeFileSync(preload,'globalThis.fetch=async()=>{throw Error("Upstream applications and network disabled for isolated smoke test")};');
 const env={...process.env,OSP_MEMBERS_STATE:join(root,'state'),OSP_MEMBERS_DEPLOYMENT:join(payload,'deployment.json'),OSP_MEMBERS_PORT:'0',OSP_MEMBERS_HOST:'127.0.0.1',OSP_MEMBERS_QUOTE_WIF_FILE:key};
 // Fastify's health is exercised directly through a one-use local port selected
 // by the OS, with all child-process outgoing network calls denied.
 const net=await import('node:net'),socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));env.OSP_MEMBERS_PORT=String(socket.address().port);await new Promise(r=>socket.close(r));
 child=spawn(process.execPath,['--import',preload,join(payload,'server.mjs')],{env,cwd:payload,stdio:['ignore','pipe','pipe']});let logs='';child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
 const deadline=Date.now()+10000;let health;
 while(Date.now()<deadline){if(child.exitCode!==null)throw Error('Standalone service exited: '+logs);try{const response=await fetch(`http://127.0.0.1:${env.OSP_MEMBERS_PORT}/healthz`,{signal:AbortSignal.timeout(1000)});health=await response.json();break;}catch{await new Promise(r=>setTimeout(r,100));}}
 assert.equal(health?.ok,true);assert.equal(health?.scope,'open-social');assert.equal(health?.quoteSigner,signer);assert.equal(health?.purchasePricing.state,'unavailable');
 const closed=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await closed;assert.equal(child.exitCode,0);child=undefined;
 const help=execFileSync(process.execPath,[join(payload,'contract-tools/scripts/rotate-membership-signer.mjs'),'--help'],{cwd:payload,encoding:'utf8'});assert.match(help,/Default is simulation/);
 console.log('Standalone package passed: protected independent key, stable restart key, denied unsafe key permissions, no-network service health, clean shutdown, rotation helper and payload integrity.');
}finally{child?.kill('SIGTERM');rmSync(root,{recursive:true,force:true});}
