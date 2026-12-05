import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';
const { chromium: pw } = await import(process.env.OSP_PLAYWRIGHT_MODULE || 'playwright');
const chromium = process.env.OSP_CHROMIUM_MODULE ? (await import(process.env.OSP_CHROMIUM_MODULE)).default : undefined;
import { ABIS, claimsAbi } from '@osp/proto';
import { encode, decode, contentHash, contentReference, contentReferenceUri, encryptContent, toBase64url, utf8, photoLocation, GAME_DAY } from '@osp/sdk';
const repo = process.cwd(), out = path.resolve(repo, process.env.OSP_OUTPUT_DIR || 'validation/media-0157');
await mkdir(out, {recursive:true});
const deployment = JSON.parse(await readFile('deployments/mainnet.json','utf8'));
const claimsAddress = '1HhrY3YhexZFJuPWiWrTpBnfwjin4tzR3X', author = '1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4';
const now = Date.now(), blobs = new Map<string,{bytes:Uint8Array; delay:number}>();
function hosted(bytes:Uint8Array, delay=250) {const hash = contentHash(bytes);blobs.set(toBase64url(hash),{bytes,delay}); return hash;}
const records = new Map<string,any>(), claims = new Map<string,any>(), clips = new Map<string,any>();
function makePost(i:number, media:any[]=[], forecast=false) {
 const id = new Uint8Array(32).fill(i), postId=toBase64url(id);
 const text=forecast?'Koinos will set a new all-time high in 2027.':`Photo post ${i}`;
 const sealed=encryptContent({content:{version:1,text,media}});
 const post:any={postId,author,sequence:String(i),versionNumber:1,contentHash:toBase64url(sealed.contentHash),previousVersion:'',audience:0,audienceId:'',epoch:0,envelope:toBase64url(sealed.bytes),media:media.map(m=>({contentHash:toBase64url(m.content_hash),mime:m.mime,size:m.size,locations:m.locations,keyRef:''})),replyTo:'',state:0,stateReason:'',replacementId:'',createdAt:String(now),updatedAt:String(now),txId:'0x1220'+'01'.repeat(32),blockHeight:'100',reactions:{total:0,byType:{}},replyCount:0,versions:[],labels:[]};
 records.set(postId,{post_id:id,author,latest_version:sealed.contentHash,version_count:1,state:0,audience:0});
 if(forecast) { const input={statement:text,confirmsAt:now+20*GAME_DAY};const bytes=utf8(JSON.stringify({version:2,question:text,options:['Agree','Disagree'],claim:input}));hosted(bytes);const ref=contentReferenceUri(contentReference(bytes));
 post.poll={definition:{question:ref,options:['0','1'],closes_at:String(now+13*GAME_DAY),forecast:{confirms_at:String(input.confirmsAt),expires_at:String(now+34*GAME_DAY),rules_version:2}}};
 claims.set(postId,{post_id:id,content_hash:sealed.contentHash,snapshot_ref:ref,author,resolver:author,rules_version:2,created_at:String(now),closes_at:String(now+13*GAME_DAY),confirms_at:String(input.confirmsAt),expires_at:String(now+34*GAME_DAY),created_block:'10',agrees:23,disagrees:7}); }
 return post;
}
const claimPost=makePost(1,[],true), ordinary=makePost(2);
const browser=await pw.launch({...(chromium && {executablePath:await chromium.executablePath(),args:chromium.args}),headless:true});
// Local synthetic photos, not external assets or personal data.
const painter=await browser.newPage();const photos:any[]=[];
for(let i=0;i<8;i++){const bytes=await painter.evaluate(i=>{const c=document.createElement('canvas');c.width=800;c.height=600;const x=c.getContext('2d')!;x.fillStyle=['#467d90','#a16340','#7e8561','#836fb0'][i%4]!;x.fillRect(0,0,800,600);x.fillStyle='#fff';x.font='bold 62px sans-serif';x.fillText(`Image ${i+1}`,80,300);return c.toDataURL('image/jpeg',.85).split(',')[1]!;},i);const original=new Uint8Array(Buffer.from(bytes,'base64'));
 const preview=await painter.evaluate(i=>{const c=document.createElement('canvas');c.width=200;c.height=150;const x=c.getContext('2d')!;x.fillStyle=['#467d90','#a16340','#7e8561','#836fb0'][i%4]!;x.fillRect(0,0,200,150);x.fillStyle='#fff';x.font='bold 18px sans-serif';x.fillText(`Image ${i+1}`,20,75);return c.toDataURL('image/jpeg',.7).split(',')[1]!;},i);const thumb=new Uint8Array(Buffer.from(preview,'base64'));
 photos.push(makePost(10+i,[{mime:'image/jpeg',size:String(original.length),content_hash:hosted(original,1500),locations:[photoLocation(deployment.contracts.publications.address,new Uint8Array(32).fill(30+i))],poster:{mime:'image/jpeg',size:String(thumb.length),content_hash:hosted(thumb,250),locations:[photoLocation(deployment.contracts.publications.address,new Uint8Array(32).fill(60+i))]}}]));}
await painter.close();
const videos:any[]=[];
for(const [i,kind] of ['landscape','portrait'].entries()) {
 const bytes=new Uint8Array(await readFile(`../reel-${kind}.webm`)), digest=hosted(bytes,120), id=new Uint8Array(32).fill(80+i);
 const url=`https://media-mainnet.opensocial.online/osp/fixture/${toBase64url(digest)}`;
 clips.set(toBase64url(id),{id,clip_kind:2,mime:'video/webm',digest,size:bytes.length,duration_ms:10000,encrypted:false,audience:0,unlock_price:'0',external_uri:url,received:1,chunk_hashes:[digest]});
 videos.push(makePost(80+i,[{mime:'video/webm',size:String(bytes.length),content_hash:digest,locations:[`osp-clip://${deployment.contracts.publications.address}/${toBase64url(id)}`]}]));
}
const gifBytes = new Uint8Array(await readFile(process.env.OSP_GIF_FIXTURE || '../fixture-animated.gif'));
const gifPost = makePost(90,[{mime:'image/gif',size:String(gifBytes.length),content_hash:hosted(gifBytes),locations:[photoLocation(deployment.contracts.publications.address,new Uint8Array(32).fill(90))]}]);
const results:any[]=[];
for(const [label,root] of [['before',process.env.OSP_BASELINE_DIR || '../baseline-0156'],['after','apps/web/dist']].filter(([label])=>!process.env.OSP_BUILDS || process.env.OSP_BUILDS.split(',').includes(label!))){
 const server=createServer(async(req,res)=>{try{const p=new URL(req.url!,'http://localhost').pathname;const file=p.includes('.')?p:'/index.html';const b=await readFile(path.join(path.resolve(repo,root),file));res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':file.endsWith('.svg')?'image/svg+xml':'text/html');res.end(b);}catch{res.writeHead(404);res.end();}});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const port=(server.address() as any).port;
 for(const scenario of (process.env.OSP_SCENARIOS || 'images,videos,gif').split(',')){
 const ctx=await browser.newContext({viewport:{width:Number(process.env.OSP_WIDTH || 390),height:844},serviceWorkers:'block',reducedMotion:scenario==='videos'?'no-preference':'reduce'});const page=await ctx.newPage();const calls:any[]=[];const errors:string[]=[];const started=Date.now();
 page.on('pageerror',e=>errors.push(e.message));
 if(scenario==='images') { const trackImages = () => {
  const frames: any[] = []; (window as any).galleryFrames = frames;
  const sample = () => {
   const items = Array.from(document.querySelectorAll('.images-page .masonry-feed > .feed-item')).flatMap(item => {
    const body = item.firstElementChild; if(!body) return []; const r = body.getBoundingClientRect();
    if(!r.height || !r.width) return []; const img = body.querySelector('img[src^="blob:"]') as HTMLImageElement | null;
    return [{x:r.x,y:r.y,b:r.bottom,h:r.height,visible:getComputedStyle(body).visibility!=='hidden',placeholder:body.classList.contains('feed-item-placeholder')||!!body.querySelector('.photo-placeholder[role="status"]'),image:!!img,decoded:!!img?.naturalWidth}];
   });
   if(items.length) frames.push({t:Math.round(performance.now()),items,overlap:items.some((a,i)=>items.slice(i+1).some(b=>a.visible && b.visible && Math.abs(a.x-b.x)<1 && a.y<b.b-1 && a.b>b.y+1))});
   if(performance.now()<15000) requestAnimationFrame(sample);
  }; requestAnimationFrame(sample);
 }; await page.addInitScript({content:'globalThis.__name=(target)=>target;('+trackImages.toString()+')();'}); }
 await page.route('**/*',async route=>{const request=route.request(),url=new URL(request.url());if(url.hostname==='127.0.0.1')return route.continue();
 const json=(body:any,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 if(request.method()==='POST' && /koinos/.test(url.hostname)){
  const input=request.postDataJSON();calls.push({at:Date.now()-started,kind:'rpc',methods:(Array.isArray(input)?input:[input]).map((q:any)=>q.method+':'+q.params?.entry_point),size:Array.isArray(input)?input.length:1});await sleep(250);
  const reply=(q:any)=>{let result:any;if(q.method==='chain.get_chain_id')result={chain_id:deployment.chainId};else if(q.method==='chain.get_head_info')result={head_topology:{height:'100',id:'0x1220'+'00'.repeat(32)},head_block_time:String(now),last_irreversible_block:'90'};else if(q.method==='chain.read_contract'){
   const abi=q.params.contract_id===claimsAddress?claimsAbi:Object.entries(deployment.contracts).map(([k,v]:any)=>v.address===q.params.contract_id?(ABIS as any)[k]:undefined).find(Boolean);
   const entry=Object.entries(abi?.methods??{}).find(([,v]:any)=>v.entry_point===q.params.entry_point) as any;
   if(!entry)return {jsonrpc:'2.0',id:q.id,result:{result:''}};
   const [method,def]=entry,args=decode(def.argument,Buffer.from(q.params.args,'base64url'));let value:any={};
   if(method==='get_claims_contract')value={version:1,address:claimsAddress};if(method==='get_status'&&q.params.contract_id===claimsAddress)value={version:2,publications:deployment.contracts.publications.address};
   if(method==='get_claim')value={value:claims.get(toBase64url(args.post_id)),now:String(now)};
   if(method==='get_music')value={value:clips.get(toBase64url(args.id))};
   if(method==='get_post')value={value:records.get(toBase64url(args.post_id))};
   result={result:toBase64url(encode(def.return,value)),logs:[]};
  }else{errors.push(`Unexpected RPC: ${q.method}`);return {jsonrpc:'2.0',id:q.id,error:{code:-32601,message:'unsupported'}};}return {jsonrpc:'2.0',id:q.id,result};};
  return json(Array.isArray(input)?input.map(reply).reverse():reply(input));
 }
 if(url.pathname==='/v1/media')return json({enabled:true,provider:'r2',chainId:deployment.chainId,contract:deployment.contracts.identity.address,publicUrl:'https://media-mainnet.opensocial.online'});
 if(url.pathname.startsWith('/osp/')){const hash=decodeURIComponent(url.pathname.split('/').pop()!);const entry=blobs.get(hash);calls.push({at:Date.now()-started,kind:'media',hash,delay:entry?.delay});if(!entry)return route.fulfill({status:404,body:''});await sleep(entry.delay);const range=request.headers()['range'];const match=range?.match(/bytes=(\d+)-(\d*)/);const begin=Number(match?.[1]||0),end=Math.min(Number(match?.[2]||entry.bytes.length-1),entry.bytes.length-1);const body=entry.bytes.slice(begin,end+1);return route.fulfill({status:match?206:200,body:Buffer.from(body),headers:{'access-control-allow-origin':'*','accept-ranges':'bytes',...(match?{'content-range':`bytes ${begin}-${end}/${entry.bytes.length}`} : {}),'content-type':url.pathname.includes('fixture')?'video/webm':'application/octet-stream','content-length':String(body.length)}});}
 if(url.pathname==='/v1/feed'||url.pathname==='/v2/feed'){await sleep(150);const offset=Number(url.searchParams.get('cursor')??'0');calls.push({at:Date.now()-started,kind:'feed',offset});return json(scenario==='claims'?{items:[claimPost,ordinary],nextCursor:null}:scenario==='videos'?{items:videos,nextCursor:null}:scenario==='gif'?{items:[gifPost],nextCursor:null}:{items:photos.slice(offset,offset+Math.max(1,Math.floor(Number(url.searchParams.get('limit')||20)/20))),nextCursor:offset+Math.max(1,Math.floor(Number(url.searchParams.get('limit')||20)/20))<8?String(offset+Math.max(1,Math.floor(Number(url.searchParams.get('limit')||20)/20))):null});}
 if(url.pathname==='/v1/status')return json({network:'mainnet',chainId:deployment.chainId,contracts:Object.fromEntries(Object.entries(deployment.contracts).map(([k,v]:any)=>[k,v.address])),head:{height:'100',id:'a'},lastIrreversible:'90',indexed:{height:'100',id:'a',stateHash:'a'},startHeight:'1',healthy:true,version:'fixture',deployed:true});
 if(url.pathname.startsWith('/v1/posts/')){const id=decodeURIComponent(url.pathname.split('/')[3]!);return json([claimPost,ordinary,...photos,...videos,gifPost].find(p=>p.postId===id)??{items:[],nextCursor:null});}
 if(url.pathname.startsWith('/v1/profiles/'))return json({error:{code:'not_found',message:'not found'}},404);
 if(url.pathname.includes('/handle')||url.hostname.includes('accounts'))return json({error:'not_found'},404);
 return json({items:[],nextCursor:null,enabled:false});
 });
 const t=Date.now();await page.goto(`http://127.0.0.1:${port}${scenario==='images'||scenario==='gif'?'/images':scenario==='videos'?'/videos':'/'}`);
 try{
 if(scenario==='videos'){
  await page.waitForFunction(()=>{const v=document.querySelector('video');return v && !v.paused && v.currentTime>.05;},null,{timeout:20000});const firstFrameMs=Date.now()-t;
  await page.waitForTimeout(500);
  await page.screenshot({path:path.join(out,`${label}-video-landscape.png`)});
  const geometry=await page.evaluate(()=>{const reel=document.querySelector('.reel-item')!.getBoundingClientRect(),card=document.querySelector('.reel-post')!.getBoundingClientRect(),v=document.querySelector('video')!,vb=v.getBoundingClientRect(),header=document.querySelector('.reel-post .post-header')!.getBoundingClientRect(),footer=document.querySelector('.reel-post .post-footer')!.getBoundingClientRect();return {reel:reel.toJSON(),card:card.toJSON(),video:vb.toJSON(),header:header.toJSON(),footer:footer.toJSON(),videoWidth:v.videoWidth,videoHeight:v.videoHeight,pageOverflow:document.documentElement.scrollWidth>innerWidth};});
  if(label==='after' && (geometry.pageOverflow || geometry.card.bottom>geometry.reel.bottom+1 || geometry.card.right>geometry.reel.right+1 || geometry.header.top<geometry.video.top || geometry.footer.bottom>geometry.video.bottom)) throw Error('Video layout bounds failed');
  const hasToolbar=await page.getByText('Scroll to explore').count();if(label==='after' && hasToolbar)throw Error('Unwanted video toolbar');
  const beforeSwitch=Date.now();await page.locator('.reels-feed').evaluate(el=>{el.scrollTop=el.clientHeight;});
  await page.waitForFunction(()=>{const v=document.querySelectorAll('video');return v.length>1 && v[0]!.paused && !v[1]!.paused && v[1]!.currentTime>.05;},null,{timeout:15000});const nextFrameMs=Date.now()-beforeSwitch;
  await page.screenshot({path:path.join(out,`${label}-video-portrait.png`)});
  if(label==='after') { await page.locator('.reel-post').nth(1).getByRole('button',{name:'Share post'}).click();await page.getByRole('button',{name:'Close share options'}).click(); }
  results.push({label,scenario,firstFrameMs,nextFrameMs,geometry,calls,errors});
 } else if(scenario==='gif') {
  if(label==='before'){await page.getByText('Unsupported photo format').waitFor({timeout:15000});results.push({label,scenario,unsupported:true,errors});}
  else {const img=page.locator('.image-post-visual img');await img.waitFor({timeout:15000});const firstMs=Date.now()-t;
   const one=await img.screenshot();await page.waitForTimeout(800);const two=await img.screenshot();
   const animated=!one.equals(two);await page.screenshot({path:path.join(out,`${label}-aura-gif.png`)});
   if(!animated)throw Error('GIF frames did not change');results.push({label,scenario,firstMs,animated,errors});}
 } else if(scenario==='claims'){
  await page.locator('.claim-split[aria-label="23 accounts agree and 7 accounts disagree"]').waitFor({timeout:20000});const readyMs=Date.now()-t;
  await page.locator('.claim-card').first().scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,`${label}-claims-mobile.png`)});
  await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(out,`${label}-claims-desktop.png`)});
  if (label === 'after') {
  await page.locator('.claim-card').first().getByRole('button',{name:'Share post'}).click();
  const share = new URL(await page.getByRole('link',{name:/Share on X/}).getAttribute('href'));
  if(!share.searchParams.get('text')?.includes('Prove me wrong!') || !share.searchParams.get('url')?.startsWith('https://opensocial.online/post/')) throw Error('Claim sharing regression');
  await page.getByRole('button',{name:'Close share options'}).click();
  }
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) throw Error('Horizontal page overflow');
  results.push({label,scenario,readyMs,calls,errors});
 }else{
  await page.waitForFunction(()=>!!document.querySelector('.images-page .media-photo img')||!!document.querySelector('.images-page img[src^="blob:"]'),{timeout:20000});const firstMs=Date.now()-t;
  await page.waitForTimeout(3500);const loaded=await page.locator('.images-page img[src^="blob:"]').count();
  await page.screenshot({path:path.join(out,`${label}-images-mobile.png`)});
  const frames = await page.evaluate(()=>(window as any).galleryFrames);
  await writeFile(path.join(out,`${label}-image-frames.json`),JSON.stringify(frames,null,2));
  results.push({label,scenario,firstMs,loaded,overlapFrames:frames.filter((f:any)=>f.overlap).length,placeholderFrames:frames.filter((f:any)=>f.items.some((i:any)=>i.visible&&i.placeholder)).length,undecodedFrames:frames.filter((f:any)=>f.items.some((i:any)=>i.image&&!i.decoded)).length,calls,errors});
 }
 }catch(e){results.push({label,scenario,error:String(e),body:(await page.locator('body').innerText()).slice(-4000),calls,errors});await page.screenshot({path:path.join(out,`${label}-${scenario}-error.png`)});}
 await ctx.close();console.log(JSON.stringify(results.at(-1)));
 }
 await new Promise<void>(r=>server.close(()=>r()));
}
await browser.close();await writeFile(path.join(out,'results.json'),JSON.stringify(results,null,2));

if(results.some(result=>result.error || result.errors?.length || result.label==='after' && (result.overlapFrames || result.placeholderFrames || result.undecodedFrames))) process.exitCode=1;
