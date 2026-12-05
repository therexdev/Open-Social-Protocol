import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {ABIS} from '@osp/proto';
import {encode,decode,toBase64url,encryptContent} from '@osp/sdk';
const {chromium:pw}=await import(process.env.OSP_PLAYWRIGHT_MODULE||'playwright');
const chromium=process.env.OSP_CHROMIUM_MODULE?(await import(process.env.OSP_CHROMIUM_MODULE)).default:undefined;
const deployment=JSON.parse(await readFile('deployments/mainnet.json','utf8'));
const account='1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4', postId=toBase64url(new Uint8Array(32).fill(25));
const sealed=encryptContent({content:{version:1,text:'Background profile post has finished loading.',media:[]}});
const post:any={postId,author:account,versionNumber:1,contentHash:toBase64url(sealed.contentHash),envelope:toBase64url(sealed.bytes),state:0,audience:0,media:[],replyTo:'',labels:[],reactions:{total:0,byType:{}},replyCount:0,createdAt:String(Date.now()),updatedAt:String(Date.now())};
const out=path.resolve(process.env.OSP_VALIDATION_OUTPUT||'validation/profile-tabs-0158');await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{try{const pathname=new URL(req.url!,'http://localhost').pathname;const file=pathname.includes('.')?pathname:'/index.html';const bytes=await readFile(path.join(path.resolve('apps/web/dist'),file));res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':file.endsWith('.svg')?'image/svg+xml':'text/html');res.end(bytes);}catch{res.writeHead(404);res.end();}});
await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${(server.address() as any).port}`;
const browser=await pw.launch({...(chromium&&{executablePath:await chromium.executablePath(),args:chromium.args}),headless:true});
const results:any[]=[];
for(const width of [390,1440]){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});const page=await context.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 let release!:()=>void,started!:()=>void;const waiting=new Promise<void>(r=>{release=r;}),requested=new Promise<void>(r=>{started=r;});let feedReads=0;
 await page.route('**/*',async route=>{const request=route.request(),url=new URL(request.url());if(url.hostname==='127.0.0.1')return route.continue();
  const json=(value:any,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
  if(request.method()==='POST'&&/koinos/.test(url.hostname)){
   const reply=(q:any)=>{let result:any={};if(q.method==='chain.get_chain_id')result={chain_id:deployment.chainId};else if(q.method==='chain.get_head_info')result={head_topology:{height:'100'},head_block_time:String(Date.now()),last_irreversible_block:'90'};else if(q.method==='chain.read_contract'){
    const abi=Object.entries(deployment.contracts).map(([k,v]:any)=>v.address===q.params.contract_id?(ABIS as any)[k]:undefined).find(Boolean);
    const method=Object.entries(abi?.methods||{}).find(([,v]:any)=>v.entry_point===q.params.entry_point) as any;
    let value:any={};if(method){const [name,def]=method;const args=decode(def.argument,Buffer.from(q.params.args,'base64url'));if(name==='get_post'&&toBase64url(args.post_id)===postId)value={value:{post_id:args.post_id,author:account,latest_version:sealed.contentHash,version_count:1,state:0,audience:0}};result={result:toBase64url(encode(def.return,value)),logs:[]};}else result={result:''};
   }else throw Error(`Unexpected RPC ${q.method}`);return {jsonrpc:'2.0',id:q.id,result};};
   const input=request.postDataJSON();return json(Array.isArray(input)?input.map(reply):reply(input));
  }
  if(url.pathname===`/v1/accounts/${account}/posts`){if(url.searchParams.get('media')==='video')return json({items:[],nextCursor:null});feedReads++;started();await waiting;return json({items:[post],nextCursor:null});}
  if(url.pathname===`/v1/posts/${encodeURIComponent(postId)}`||url.pathname===`/v1/posts/${postId}`)return json(post);
  if(url.pathname==='/v1/status')return json({network:'mainnet',chainId:deployment.chainId,contracts:Object.fromEntries(Object.entries(deployment.contracts).map(([k,v]:any)=>[k,v.address])),head:{height:'100',id:'a'},lastIrreversible:'90',indexed:{height:'100',id:'a',stateHash:'a'},startHeight:'1',healthy:true,deployed:true});
  if(url.pathname.startsWith('/v1/profiles/')||url.hostname.includes('accounts'))return json({error:'not_found'},404);
  return json({items:[],nextCursor:null,enabled:false});
 });
 try{
  await page.goto(`${origin}/u/${account}`);await page.getByRole('tab',{name:'Music',exact:true}).waitFor();await requested;
  await page.getByRole('tab',{name:'Music',exact:true}).click();if(new URL(page.url()).searchParams.get('tab')!=='music')throw Error('Music URL did not change');
  release();await page.getByText('Background profile post has finished loading.',{exact:true}).waitFor({state:'attached'});
  if(await page.getByRole('tab',{name:'Music',exact:true}).getAttribute('aria-selected')!=='true')throw Error('Background post reset tab');
  const backgroundNode=await page.getByText('Background profile post has finished loading.',{exact:true}).elementHandle();
  for(const [title,tab] of [['Photos','photos'],['Videos','videos'],['Spaces','spaces'],['About','about'],['Music','music']]){
   await page.getByRole('tab',{name:title,exact:true}).click();if(new URL(page.url()).searchParams.get('tab')!==tab)throw Error(`Incorrect URL for ${title}`);
  }
  if(!await backgroundNode!.evaluate(node=>node.isConnected))throw Error('Switching sections unmounted background posts');
  await page.goBack();if(await page.getByRole('tab',{name:'About',exact:true}).getAttribute('aria-selected')!=='true')throw Error('Back lost section');
  await page.goForward();if(await page.getByRole('tab',{name:'Music',exact:true}).getAttribute('aria-selected')!=='true')throw Error('Forward lost section');
  const copiedMusic=page.url();await page.reload();await page.getByRole('tab',{name:'Music',exact:true}).waitFor();if(await page.getByRole('tab',{name:'Music',exact:true}).getAttribute('aria-selected')!=='true')throw Error('Reload lost Music');
  await page.goto(`${origin}/u/${account}?tab=photos`);await page.getByRole('tab',{name:'Photos',exact:true}).waitFor();if(await page.getByRole('tab',{name:'Photos',exact:true}).getAttribute('aria-selected')!=='true')throw Error('Direct link lost Photos');
  await page.screenshot({path:path.join(out,`photos-${width}.png`)});
  await page.goto(`${origin}/u/${account}?tab=groups`);await page.getByRole('tab',{name:'Spaces',exact:true}).waitFor();
  if(await page.getByRole('tab',{name:'Spaces',exact:true}).getAttribute('aria-selected')!=='true')throw Error('Legacy Groups profile link lost Spaces');
  if(await page.getByRole('tab',{name:'Spaces',exact:true}).locator('svg path').getAttribute('d')===await page.getByRole('tab',{name:'About',exact:true}).locator('svg path').getAttribute('d'))throw Error('Spaces icon missing');
  if(width>700&&await page.locator('#desktop-nav a[href="/spaces"]').count()!==1)throw Error('Spaces navigation missing');
  await page.screenshot({path:path.join(out,`spaces-${width}.png`)});
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('Profile horizontal overflow');
  results.push({width,backgroundKeptMusic:true,sectionUrls:true,backgroundPostRetained:true,historyRestoresTab:true,reloadRestoresTab:true,directPhotos:true,musicUrl:new URL(copiedMusic).pathname+new URL(copiedMusic).search,errors});
 }catch(error){release();results.push({width,error:String(error),errors});await page.screenshot({path:path.join(out,`error-${width}.png`)});}
 await context.close();
}
await browser.close();await new Promise<void>(r=>server.close(()=>r()));await writeFile(path.join(out,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));if(results.some(r=>r.error||r.errors.length))process.exitCode=1;
