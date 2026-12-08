#!/usr/bin/env node
// Insert the Members include into the existing exact TLS vhost, preserving a
// private config backup. No application database or key is opened or restored.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const host='sponsor.opensocial.online',include='include /etc/nginx/snippets/osp-members.conf;';
function clean(source){let out='',quote='',comment=false;for(let i=0;i<source.length;i++){const c=source[i];if(comment){if(c==='\n'){comment=false;out+='\n';}else out+=' ';continue;}if(quote){if(c==='\\'){out+='  ';i++;continue;}if(c===quote)quote='';out+=' ';continue;}if(c==='"'||c==="'"){quote=c;out+=' ';continue;}if(c==='#'){comment=true;out+=' ';continue;}out+=c;}return out;}
const dump=execFileSync('nginx',['-T'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}),files=[...new Set([...dump.matchAll(/^# configuration file (\/[^\n:]+):/gm)].map(m=>fs.realpathSync(m[1])))];
const matches=[];
for(const file of files){const bytes=fs.readFileSync(file),source=bytes.toString('utf8'),flat=clean(source);for(const match of flat.matchAll(/\bserver\s*\{/g)){const start=match.index,endStart=start+match[0].length;let depth=1,end=endStart;while(depth&&end<flat.length){if(flat[end]==='{')depth++;else if(flat[end]==='}')depth--;end++;}if(depth)throw Error('Unbalanced nginx server configuration');const body=flat.slice(endStart,end-1);const names=/\bserver_name\s+([^;]+);/.exec(body)?.[1].split(/\s+/)||[];if(names.includes(host)&&/\blisten\s+[^;]*\b443\b[^;]*\bssl\b[^;]*;/.test(body))matches.push({file,bytes,source,at:end-1});}}
if(matches.length!==1)throw Error('Expected exactly one existing sponsor.opensocial.online TLS server block; add the Members include manually after reviewing nginx -T');
const m=matches[0];if(m.source.includes(include)){console.log('Members nginx include already installed');process.exit(0);}
const stat=fs.lstatSync(m.file);if(!stat.isFile()||stat.nlink!==1||stat.uid!==0||stat.mode&0o022)throw Error('Protected root-owned nginx configuration required');
const backup=fs.mkdtempSync('/var/backups/osp/members-nginx-');fs.chmodSync(backup,0o700);fs.writeFileSync(path.join(backup,'site.conf'),m.bytes,{mode:0o600,flag:'wx'});
const next=m.source.slice(0,m.at)+'    '+include+'\n'+m.source.slice(m.at),temp=m.file+'.osp-members.tmp';
function write(bytes){const fd=fs.openSync(temp,'wx',stat.mode&0o777);try{fs.writeFileSync(fd,bytes);fs.fchownSync(fd,stat.uid,stat.gid);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,m.file);}
if(!fs.readFileSync(m.file).equals(m.bytes))throw Error('Concurrent nginx change preserved');write(next);
try{execFileSync('nginx',['-t'],{stdio:'inherit'});}catch(error){write(m.bytes);throw error;}
execFileSync('systemctl',['reload','nginx'],{stdio:'inherit'});console.log('Installed Open Social Members route. Nginx config backup: '+backup);
