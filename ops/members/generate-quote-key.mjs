#!/usr/bin/env node
// Run on the Open Social VPS as osp-members. Never prints private material.
import {randomBytes} from 'node:crypto';
import {mkdirSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,readFileSync} from 'node:fs';
import {dirname,isAbsolute} from 'node:path';
import {Signer} from 'koilib';
const file=process.argv[2];if(!file||!isAbsolute(file))throw Error('Provide the absolute private quote-key file path');process.umask(0o077);
mkdirSync(dirname(file),{recursive:true,mode:0o700});const dir=lstatSync(dirname(file));if(dir.isSymbolicLink()||(dir.mode&0o022)||dir.uid!==process.getuid())throw Error('Private service-owned key directory required');
let signer;
try{const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||(s.mode&0o077)||s.uid!==process.getuid())throw Error('Protected service-owned key file required');signer=Signer.fromWif(readFileSync(file,'utf8').trim());}
catch(error){if(error.code!=='ENOENT')throw error;signer=Signer.fromSeed(randomBytes(32).toString('hex'));const fd=openSync(file,'wx',0o600);try{writeFileSync(fd,signer.getPrivateKey('wif')+'\n');fsyncSync(fd);}finally{closeSync(fd);}}
const dirFd=openSync(dirname(file),'r');try{fsyncSync(dirFd);}finally{closeSync(dirFd);}
if(signer.getAddress()==='1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K')throw Error('Use a dedicated Open Social key, not the KAI verifier');
console.log(signer.getAddress());
