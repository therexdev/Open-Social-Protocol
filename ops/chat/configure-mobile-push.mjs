import {createECDH,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,statSync,chownSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

function entries(text){return Object.fromEntries(text.split(/\r?\n/).filter(s=>/^[A-Z_][A-Z_0-9]*=/.test(s)).map(s=>{const n=s.indexOf('=');return [s.slice(0,n),s.slice(n+1).replace(/^(['"])(.*)\1$/,'$2')];}));}
function update(path,text,values){
  const previous=statSync(path),keys=new Set(Object.keys(values));
  const body=text.split(/\r?\n/).filter(s=>!keys.has(s.split('=')[0])).join('\n').trimEnd()+'\n'+Object.entries(values).map(([k,v])=>`${k}=${v}`).join('\n')+'\n';
  const temp=`${path}.mobile-${process.pid}`;writeFileSync(temp,body,{mode:previous.mode&0o777,flag:'wx'});chownSync(temp,previous.uid,previous.gid);renameSync(temp,path);
}
/** Idempotent: never rotate an existing notification key or change other settings. */
export function configure(chatPath,indexerPath){
  const chatText=readFileSync(chatPath,'utf8'),indexText=readFileSync(indexerPath,'utf8'),chat=entries(chatText),index=entries(indexText);
  const secret=key=>chat[`${key}_FILE`]?readFileSync(chat[`${key}_FILE`],'utf8').trim():chat[key];
  let publicKey=secret('OSP_PUSH_PUBLIC_KEY'),privateKey=secret('OSP_PUSH_PRIVATE_KEY');
  if(!!publicKey!==!!privateKey)throw Error('Incomplete existing push key pair; restore both keys before updating.');
  if(!publicKey){const ecdh=createECDH('prime256v1');ecdh.generateKeys();publicKey=ecdh.getPublicKey().toString('base64url');privateKey=ecdh.getPrivateKey().toString('base64url');}
  if(!/^[\w-]{87}$/.test(publicKey)||!/^[\w-]{43}$/.test(privateKey))throw Error('Invalid existing push keys.');
  const ecdh=createECDH('prime256v1');ecdh.setPrivateKey(Buffer.from(privateKey,'base64url'));if(ecdh.getPublicKey().toString('base64url')!==publicKey)throw Error('Existing push keys do not match.');
  const token=secret('OSP_PUSH_DELIVERY_TOKEN')??index.OSP_PUSH_DELIVERY_TOKEN??randomBytes(32).toString('base64url');
  if(!/^[\w-]{32,128}$/.test(token))throw Error('Invalid existing activity delivery token.');
  update(indexerPath,indexText,{OSP_PUSH_DELIVERY_TOKEN:token});
  update(chatPath,chatText,{OSP_PUSH_PUBLIC_KEY:publicKey,OSP_PUSH_PRIVATE_KEY:privateKey,OSP_PUSH_SUBJECT:chat.OSP_PUSH_SUBJECT??'https://opensocial.online',OSP_PUSH_INDEXER_URL:chat.OSP_PUSH_INDEXER_URL??'http://127.0.0.1:8789',OSP_PUSH_DELIVERY_TOKEN:token});
}
if(process.argv[1]===fileURLToPath(import.meta.url)){if(process.getuid?.()!==0)throw Error('Run with sudo.');configure('/etc/osp-chat/chat.env','/etc/osp/mainnet-indexer.env');console.log('Phone notification keys and the activity connection are configured.');}
