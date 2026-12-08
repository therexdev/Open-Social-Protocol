import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,statSync,rmSync,readdirSync,chmodSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
const source=readFileSync(fileURLToPath(new URL("../ops/members/install-service.sh",import.meta.url)),"utf8");
const section=source.slice(source.indexOf("osp_readable_runtime()"),source.indexOf("osp_env=/etc/osp-members/members.env"));
assert(section.includes('runuser -u osp-members'));
function fixture(){
 const root=mkdtempSync(join(tmpdir(),"osp-members-permissions-")),release=join(root,"release"),bin=join(root,"bin");mkdirSync(bin);
 const old=process.umask(0o077);try{
  for(const dir of ["node_modules/koilib","node_modules/fastify","node_modules/@fastify/cors","contract-tools/scripts","contract-tools/deployments/memberships","contract-tools/packages/contracts/build/release","contract-tools/deployment-progress"]){mkdirSync(join(release,dir),{recursive:true});}
  for(const dep of ["koilib","fastify","@fastify/cors"]){const dir=join(release,"node_modules",dep);writeFileSync(join(dir,"package.json"),JSON.stringify({name:dep,type:"module",exports:"./index.js"}));writeFileSync(join(dir,"index.js"),"export const loaded=true;\n");}
  writeFileSync(join(release,"contract-tools/scripts/rotate.mjs"),"// public operator code\n");
  writeFileSync(join(release,"contract-tools/deployment-progress/pending.json"),'{"transaction":"preserve-exact-checkpoint"}\n');
  mkdirSync(join(root,"private-state"));writeFileSync(join(root,"private-state/quote.wif"),"DISPOSABLE_TEST_SENTINEL\n");writeFileSync(join(root,"private-state/members.sqlite"),"state-must-not-change\n");
 }finally{process.umask(old);}
 return {root,release,bin,run:(fail=false)=>{
  // No user switching or real system service exists in this fixture. Execute
  // the actual production permission/import/marker block on isolated files.
  writeFileSync(join(bin,"runuser"),fail?"#!/bin/sh\nexit 29\n":"#!/bin/sh\nwhile [ \"$1\" != -- ]; do shift; done\nshift\nexec \"$@\"\n",{mode:0o700});
  return spawnSync("bash",["-c",'set -Eeuo pipefail\nosp_release=$1\nosp_node=$2\n'+section,"members-permission-test",release,process.execPath],{env:{...process.env,PATH:bin+":"+process.env.PATH},encoding:"utf8",timeout:10000});
 },close:()=>rmSync(root,{recursive:true,force:true})};
}
function publicTree(dir:string){for(const entry of readdirSync(dir,{withFileTypes:true})){const file=join(dir,entry.name),mode=statSync(file).mode&0o777;assert.equal(mode&0o044,0o044,file);if(entry.isDirectory()){assert.equal(mode&0o011,0o011,file);publicTree(file);}}}
test("repairs restrictive npm and contract-code permissions without exposing keys, state or checkpoints",()=>{
 const f=fixture();try{
  assert.equal(statSync(join(f.release,"node_modules/koilib")).mode&0o777,0o700);assert.equal(statSync(join(f.release,"node_modules/koilib/package.json")).mode&0o777,0o600);
  const result=f.run();assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/runtime imports passed/);publicTree(join(f.release,"node_modules"));
  for(const dir of ["scripts","deployments","packages"])publicTree(join(f.release,"contract-tools",dir));
  assert.equal(statSync(join(f.release,"contract-tools")).mode&0o777,0o755);assert.equal(statSync(join(f.release,".installed")).mode&0o777,0o644);
  for(const file of [join(f.root,"private-state/quote.wif"),join(f.root,"private-state/members.sqlite"),join(f.release,"contract-tools/deployment-progress/pending.json")])assert.equal(statSync(file).mode&0o777,0o600);
  assert.equal(statSync(join(f.root,"private-state")).mode&0o777,0o700);assert.equal(statSync(join(f.release,"contract-tools/deployment-progress")).mode&0o777,0o700);
  assert.equal(readFileSync(join(f.root,"private-state/quote.wif"),"utf8"),"DISPOSABLE_TEST_SENTINEL\n");assert.equal(readFileSync(join(f.root,"private-state/members.sqlite"),"utf8"),"state-must-not-change\n");
 }finally{f.close();}
});
test("a failed service-user import prevents marking the release installed",()=>{
 const f=fixture();try{const result=f.run(true);assert.equal(result.status,29);assert(!readdirSync(f.release).includes(".installed"));}finally{f.close();}
});
test("an already marked partial install still repairs and rechecks runtime access",()=>{
 const f=fixture();try{writeFileSync(join(f.release,".installed"),"");const result=f.run();assert.equal(result.status,0,result.stderr);publicTree(join(f.release,"node_modules"));}finally{f.close();}
});
