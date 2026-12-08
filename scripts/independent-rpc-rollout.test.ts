import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";

const sponsor="sha256:84cc5b9fa62fb78461d1a4e8b317dd7e1c3bc06abafaace0a30293672b27514d",indexer="sha256:380a6590111595bdcfd3528c29bda541f8957974589a69e9665727cc132b95d6";
function fixture(mode="normal"){
 const root=mkdtempSync(join(tmpdir(),"osp-rpc-rollout-")),bin=join(root,"bin");mkdirSync(bin);
 const files=[join(root,"base.compose.yml"),join(root,"paid-mana.compose.yml")];for(const file of files)writeFileSync(file,"services: {}\n");
 writeFileSync(join(root,"chat.env"),"OSP_CHAT_RPC=https://api.koinosai.com\nOTHER_SETTING=preserved\n");
 const state=join(root,"state.json"),log=join(root,"calls.jsonl");writeFileSync(state,JSON.stringify({mode,files,sponsor,indexer,up:false}));
 const fake=`#!/usr/bin/env node
const fs=require('node:fs'),a=process.argv.slice(2),file=process.env.OSP_TEST_STATE,s=JSON.parse(fs.readFileSync(file,'utf8'));
fs.appendFileSync(process.env.OSP_TEST_LOG,JSON.stringify(a)+'\\n');
if(a[0]==='ps'){const role=a.some(v=>v.endsWith('service=indexer'))?'indexer':'sponsor';console.log(s.mode==='multiple'&&role==='sponsor'?'a'.repeat(12)+'\\n'+'c'.repeat(12):role==='sponsor'?'a'.repeat(12):'b'.repeat(12));}
else if(a[0]==='inspect'){
 if(a.at(-1).includes('config_files'))console.log(s.files.join(','));
 else console.log(s.mode==='invalid-image'?'unverified':s.up&&s.mode==='changed-after'?'sha256:'+'f'.repeat(64):a[1][0]==='a'?s.sponsor:s.indexer);
}else if(a[0]==='compose'&&a.includes('up')){
 const override=a[a.lastIndexOf('-f')+1],body=fs.readFileSync(override,'utf8');
 if(!body.includes('image: '+s.sponsor)||!body.includes('image: '+s.indexer)||body.split('pull_policy: never').length!==3)throw Error('Installed images were not pinned');
 if(!s.files.every(p=>a.includes(p)))throw Error('Active Compose overrides lost');
 s.up=true;fs.writeFileSync(file,JSON.stringify(s));
}
`;
 writeFileSync(join(bin,"docker"),fake,{mode:0o700});writeFileSync(join(bin,"systemctl"),"#!/usr/bin/env node\nrequire('node:fs').appendFileSync(process.env.OSP_TEST_LOG,JSON.stringify(['systemctl',...process.argv.slice(2)])+'\\n');\n",{mode:0o700});
 // Exercise the production shell against a fake daemon. Only root/path setup
 // is redirected into the disposable fixture; no real service is available.
 const original=readFileSync(fileURLToPath(new URL("../ops/members/use-independent-rpc.sh",import.meta.url)),"utf8");
 assert.equal(original.split("\n").filter(line=>line.startsWith("(( EUID == 0 ))")).length,1);
 const script=original.split("\n").filter(line=>!line.startsWith("(( EUID == 0 ))")).join("\n").replaceAll("/var/backups/osp",join(root,"backups")).replaceAll("/run/lock/osp-mainnet-update.lock",join(root,"update.lock")).replaceAll("/etc/osp-chat/chat.env",join(root,"chat.env"));
 const scriptFile=join(root,"run.sh");writeFileSync(scriptFile,script);
 const run=()=>spawnSync("bash",[scriptFile],{env:{...process.env,PATH:bin+":"+process.env.PATH,OSP_TEST_STATE:state,OSP_TEST_LOG:log},encoding:"utf8",timeout:10000});
 return {root,run,calls:()=>readFileSync(log,"utf8").trim().split("\n").map(v=>JSON.parse(v) as string[]),close:()=>rmSync(root,{recursive:true,force:true})};
}
test("RPC rollout retains exact running images, all Compose overrides and other chat settings",()=>{
 const f=fixture();try{const result=f.run();assert.equal(result.status,0,result.stderr);const calls=f.calls();assert.equal(calls.filter(v=>v[0]==="compose"&&v.includes("up")).length,1);assert(calls.some(v=>v[0]==="systemctl"&&v[1]==="restart"&&v[2]==="osp-chat.service"));
  const chat=readFileSync(join(f.root,"chat.env"),"utf8");assert(chat.includes("OSP_CHAT_RPC=https://api.koinos.io,https://api.koinosblocks.com\n"));assert(chat.includes("OTHER_SETTING=preserved\n"));
  const backup=join(f.root,"backups",readdirSync(join(f.root,"backups"))[0]!);assert.equal(readFileSync(join(backup,"chat.env"),"utf8"),"OSP_CHAT_RPC=https://api.koinosai.com\nOTHER_SETTING=preserved\n");
 }finally{f.close();}
});
test("ambiguous containers and unverified image IDs stop before recreating services",()=>{
 for(const mode of ["multiple","invalid-image"]){const f=fixture(mode);try{const result=f.run();assert.notEqual(result.status,0);assert(!f.calls().some(v=>v[0]==="compose"&&v.includes("up")));}finally{f.close();}}
});
test("unexpected post-restart image changes fail before touching chat",()=>{
 const f=fixture("changed-after");try{const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/image changed unexpectedly/);assert(!f.calls().some(v=>v[0]==="systemctl"));assert(readFileSync(join(f.root,"chat.env"),"utf8").includes("api.koinosai.com"));}finally{f.close();}
});
