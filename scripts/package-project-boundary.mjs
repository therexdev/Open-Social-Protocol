#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
const root=process.cwd(),out=path.resolve(process.argv[2]||'../deliverables'),payload=path.join(out,'members-server-0.17.0');fs.mkdirSync(payload,{recursive:true});
const banner='import {createRequire as ospCreateRequire} from "node:module"; const require=ospCreateRequire(import.meta.url);';
const options={bundle:true,platform:'node',target:'node22',format:'esm',external:['fastify','@fastify/cors','koilib'],banner:{js:banner},logLevel:'warning'};
await build({...options,entryPoints:['apps/members/src/main.ts'],outfile:path.join(payload,'server.mjs')});
const tools=path.join(payload,'contract-tools');fs.mkdirSync(path.join(tools,'scripts'),{recursive:true});fs.mkdirSync(path.join(tools,'deployments','memberships'),{recursive:true});fs.mkdirSync(path.join(tools,'packages','contracts','build','release'),{recursive:true});
await build({...options,entryPoints:['scripts/rotate-membership-signer.ts'],outfile:path.join(tools,'scripts','rotate-membership-signer.mjs')});
for(const [from,to] of [['ops/members/install-service.sh','install-service.sh'],['ops/members/generate-quote-key.mjs','generate-quote-key.mjs'],['ops/members/install-nginx.mjs','install-nginx.mjs'],['ops/members/nginx-location.conf','nginx-location.conf'],['ops/members/use-independent-rpc.sh','use-independent-rpc.sh'],['ops/audit-project-boundaries.mjs','audit-project-boundaries.mjs'],['deployments/mainnet.json','deployment.json'],['docs/project-boundary-rollout-0.17.0.md','README.md']])fs.copyFileSync(path.join(root,from),path.join(payload,to));
fs.copyFileSync('deployments/mainnet.json',path.join(tools,'deployments','mainnet.json'));fs.copyFileSync('deployments/memberships/mainnet.json',path.join(tools,'deployments','memberships','mainnet.json'));
for(const name of ['token.wasm','token.abi'])fs.copyFileSync(path.join(root,'packages/contracts/build/release',name),path.join(tools,'packages/contracts/build/release',name));
const rotateWrapper=fs.readFileSync('ops/members/rotate-signer.sh','utf8').replace('cd "$(dirname "${BASH_SOURCE[0]}")/../.."','cd "$(dirname "${BASH_SOURCE[0]}")"').replace('node --import tsx scripts/rotate-membership-signer.ts','node scripts/rotate-membership-signer.mjs');
fs.writeFileSync(path.join(tools,'rotate-signer.sh'),rotateWrapper,{mode:0o700});
const deps={};for(const name of ['fastify','@fastify/cors','koilib'])deps[name]=JSON.parse(fs.readFileSync(path.join(root,'node_modules',name,'package.json'),'utf8')).version;
fs.writeFileSync(path.join(payload,'package.json'),JSON.stringify({name:'opensocial-members-service',version:'0.17.0',private:true,type:'module',engines:{node:'>=22.5.0'},dependencies:deps},null,2)+'\n');
execFileSync('npm',['install','--package-lock-only','--ignore-scripts','--no-audit','--no-fund'],{cwd:payload,stdio:'pipe'});
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.name!=='node_modules').flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const sums=files(payload).filter(file=>path.basename(file)!=='SHA256SUMS').sort().map(file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')+'  '+path.relative(payload,file)).join('\n')+'\n';fs.writeFileSync(path.join(payload,'SHA256SUMS'),sums);
execFileSync('bash',['-n',path.join(payload,'install-service.sh')]);execFileSync('bash',['-n',path.join(tools,'rotate-signer.sh')]);
const zip=path.join(out,'OpenSocial-Members-Service-0.17.0.zip');
execFileSync('python3',['-c','import sys,zipfile,pathlib;root=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);z=zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED,compresslevel=9);[z.write(p,p.relative_to(root))for p in sorted(root.rglob("*"))if p.is_file() and "node_modules" not in p.parts];z.close()',payload,zip]);
console.log(JSON.stringify({file:zip,sha256:createHash('sha256').update(fs.readFileSync(zip)).digest('hex'),bytes:fs.statSync(zip).size,payload}));
