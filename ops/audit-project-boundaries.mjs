#!/usr/bin/env node
// Read-only and redacted. No key contents, environment dump, signatures,
// transactions, account tokens, database rows or private file hashes are printed.
import fs from 'node:fs';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
const run=(exe,args)=>{try{return execFileSync(exe,args,{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000}).trim();}catch{return '';}};
const origin=value=>{try{return new URL(value).origin;}catch{return null;}};
function envPublic(source){const out={};for(const line of source.split(/\r?\n/)){const m=/^([A-Z0-9_]+)=(.*)$/.exec(line.trim());if(!m)continue;let value=m[2].trim().replace(/^(["'])(.*)\1$/,'$2');if(/^(OSP_.*_RPC|OSP_RPC|KOIN_RPC_URLS)$/.test(m[1]))out[m[1]]=value.split(',').map(v=>origin(v.trim())).filter(Boolean);else if(/^(OSP_.*_(PUBLIC_URL|SPONSOR_URL|INDEXER_URL))$/.test(m[1]))out[m[1]]=origin(value);else if(m[1]==='KAI_OPEN_SOCIAL_CONFIG')out[m[1]]='configured';}return out;}
function filePublic(file){try{return envPublic(fs.readFileSync(file,'utf8'));}catch{return {unreadable:true};}}
const units=['osp-members.service','osp-chat.service','osp-accounts.service','osp-indexer.service','osp-sponsor.service','kai-koin-prepaid.service'];
const services=units.map(unit=>({unit,active:run('systemctl',['show',unit,'--property=ActiveState','--value']),user:run('systemctl',['show',unit,'--property=User','--value']),workingDirectory:run('systemctl',['show',unit,'--property=WorkingDirectory','--value'])})).filter(v=>v.workingDirectory||v.active==='active');
const publicEnvironment=Object.fromEntries(['/etc/osp-members/members.env','/etc/osp-chat/chat.env','/etc/osp-accounts/accounts.env','/etc/kai-koin-prepaid/account.env'].filter(file=>fs.existsSync(file)).map(file=>[file,filePublic(file)]));
const dockerIds=run('docker',['ps','-q','--filter','label=com.docker.compose.project=osp-mainnet']).split('\n').filter(Boolean),containers=[];
for(const id of dockerIds){const raw=run('docker',['inspect',id]);if(!raw)continue;const value=JSON.parse(raw)[0];containers.push({service:value.Config?.Labels?.['com.docker.compose.service'],image:value.Image,publicEnvironment:envPublic((value.Config?.Env||[]).join('\n'))});}
const configurations={};for(const file of ['/etc/kai-koin-prepaid/open-social.json','/etc/kai-koin-prepaid/runtime.json']){try{const c=JSON.parse(fs.readFileSync(file,'utf8'));configurations[file]={chainId:c.chainId??c.deployment?.chainId,identity:c.identity,membershipContract:c.membershipContract,legacyQuoteSigner:c.quoteSigner,nativeCreditVerifier:c.deployment?.verifier,purchasePricingSource:c.purchasePricing?.source??(c.purchasePricing?'configured':undefined)};}catch{}}
const containsKaiRpc=value=>JSON.stringify(value).includes('api.koinosai.com');
const keyPath="/var/lib/osp-members/quote.wif";let quoteKeyPermissions;try{const s=fs.lstatSync(keyPath);quoteKeyPermissions={path:keyPath,uid:s.uid,gid:s.gid,mode:(s.mode&0o777).toString(8),regular:s.isFile(),symlink:s.isSymbolicLink(),singleLink:s.nlink===1};}catch{}
console.log(JSON.stringify({quoteKeyPermissions,host:os.hostname(),readOnly:true,services,publicEnvironment,containers,configurations,openSocialUsesKaiRpc:containsKaiRpc(Object.fromEntries(Object.entries(publicEnvironment).filter(([k])=>!k.includes('kai-koin'))))||containers.some(v=>containsKaiRpc(v.publicEnvironment))},null,2));
