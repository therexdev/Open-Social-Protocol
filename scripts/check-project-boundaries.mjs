#!/usr/bin/env node
// Enforce the approved integration edge, independent of network availability.
import fs from 'node:fs';
import path from 'node:path';
const root=process.cwd(),failures=[];
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
for(const dir of ['apps/members/src','packages/sdk/src','deployments','ops/mainnet'])for(const file of files(path.join(root,dir))){
 if(!/\.(?:ts|js|cjs|json|example)$/.test(file)||/\.test\./.test(file))continue;
 const value=fs.readFileSync(file,'utf8');if(/https?:\/\/[^\s"']*koinosai\.com/i.test(value))failures.push(path.relative(root,file)+': product-specific AI endpoint outside the allowed agent adapter');
 if(dir==='apps/members/src'&&/kai-scheduler|\.\.\/.*koin-network|lib\/open-social/.test(value))failures.push(path.relative(root,file)+': cross-project runtime dependency');
}
for(const file of files(path.join(root,'apps/web/src/features/members'))){if(!/\.(?:ts|tsx)$/.test(file)||/\.test\./.test(file))continue;
 const value=fs.readFileSync(file,'utf8');if(/koinosai\.com|KAI-WALLET-CREDIT-SESSION|VITE_OSP_KAI/.test(value))failures.push(path.relative(root,file)+': membership authority depends on an AI service');
 if(!file.endsWith('/AccountPage.tsx')&&/from\s+["'][^"']*\/kai\//.test(value))failures.push(path.relative(root,file)+': membership core imports the embedded agent');
}
if(failures.length){console.error(failures.join('\n'));process.exit(1);}console.log('Project boundaries verified: Open Social membership authority and default infrastructure are independent; the agent/credit adapter remains explicit.');
