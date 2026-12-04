import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {configure} from './configure-mobile-push.mjs';
test('notification setup preserves existing settings, private permissions and VAPID keys across repeat updates',()=>{
 const dir=mkdtempSync(join(tmpdir(),'osp-push-config-')),chat=join(dir,'chat.env'),index=join(dir,'indexer.env');
 try{writeFileSync(chat,'# Sponsor stays unchanged\nOSP_SPONSOR_KEY_FILE=/private/key\n',{mode:0o640});writeFileSync(index,'OSP_NETWORK=mainnet\n',{mode:0o600});configure(chat,index);
 const a=readFileSync(chat,'utf8'),b=readFileSync(index,'utf8');assert.match(a,/OSP_SPONSOR_KEY_FILE=\/private\/key/);assert.match(a,/OSP_PUSH_PUBLIC_KEY=[\w-]{87}\n/);assert.match(a,/OSP_PUSH_PRIVATE_KEY=[\w-]{43}\n/);assert.match(b,/OSP_NETWORK=mainnet/);assert.equal(a.match(/OSP_PUSH_DELIVERY_TOKEN=(.+)/)[1],b.match(/OSP_PUSH_DELIVERY_TOKEN=(.+)/)[1]);assert.equal(statSync(chat).mode&0o777,0o640);configure(chat,index);assert.equal(readFileSync(chat,'utf8'),a);assert.equal(readFileSync(index,'utf8'),b);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
