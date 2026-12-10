// Browser regression: real components and styles, isolated read/publish fixtures, no external requests.
// Requires playwright-core and Chromium; OSP_PLAYWRIGHT_MODULE / OSP_CHROMIUM_PATH may point to local installs.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const web = path.join(repo, 'apps/web');
const {createServer} = await import(path.join(repo,'node_modules/vite/dist/node/index.js'));
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.OSP_PLAYWRIGHT_MODULE || 'playwright-core');
const fixtureRoot = path.join(web,'.comments-browser-fixture');
await fs.mkdir(fixtureRoot,{recursive:true});
const put = (name,content)=>fs.writeFile(path.join(fixtureRoot,name),content);
const sources = {
  'services.ts': `export const useServices=()=>window.commentsFixture.services; export const useOptionalServices=useServices;`,
  'vault.ts': `export const useVault=pick=>pick(window.commentsFixture.vault); export const useVaultStore=()=>({getState:()=>window.commentsFixture.vault});`,
  'session.ts': `export const useCanAct=()=>({ok:true}); export const useSession=()=>undefined; export const useMe=()=>undefined; export const useSubmitContext=()=>undefined; export const REGISTER_FIRST='Register';`,
  'content.ts': `export const usePostContent=post=>({status:'plain',content:{text:window.commentsFixture.text[post.postId]||'A comment',media:[]}});`,
  'publishing.ts': `export const usePublishing=()=>window.commentsFixture.publishing;`,
  'publish.ts': `export const usePublish=()=>({ready:true,start:async request=>{window.commentsFixture.sent.push(request.draft);return request.draft;}});`,
  'profiles.ts': `export const useProfileName=account=>account==='me'?'You':account; export const useProfileInfo=()=>undefined;`,
  'people.ts': `export const useMessagePeople=()=>({friends:[],blocked:[],name:id=>id});`,
  'experience.ts': `export const usePostExperience=()=>window.commentsFixture.experience;`,
};
await Promise.all(Object.entries(sources).map(([name,content])=>put(name,content)));
const mockPaths = {
  '/api/services':'services.ts','/vault/context':'vault.ts','/features/session':'session.ts',
  '/features/feed/usePostContent':'content.ts','/features/composer/PublishingProvider':'publishing.ts',
  '/features/composer/usePublish':'publish.ts','/features/profile/useProfileName':'profiles.ts',
  '/features/messages/useMessagePeople':'people.ts','/features/feed/PostExperience':'experience.ts',
};
await put('index.html',`<html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/\.comments-browser-fixture/entry.tsx"></script></html>`);
await put('entry.tsx',`
import React,{useState,lazy,Suspense} from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';
import '../src/theme/appearance.css';import '../src/styles.css';import '../src/glass.css';import '../src/theme/refractive.css';import '../src/theme/glassReflections.css';import '../src/alive.css';import '../src/theme/glassInteractions.css';import '../src/theme/classic.css';
import{startAppearance}from'../src/theme/appearance';import{useSettings}from'../src/stores/settings';
const Sheet=lazy(()=>import('../src/features/post/ConversationSheet'));
const make=(id,parent='',count=0)=>({postId:id,replyTo:parent,replyCount:count,author:id==='one'?'Rex':id==='two'?'Mike':'Community',contentHash:id,versionNumber:1,createdAt:String(Date.now()-86400000),audience:0,state:0,reactions:{total:0,byType:{}},labels:[],versions:[],media:[]});
const base=make('post','',8),top=Array.from({length:8},(_,i)=>make(i===0?'one':'top'+i,'post',i===0?1:0));
const children={post:top,one:[make('two','one',1)],two:[make('three','two',1)],three:[make('four','three')]};
const all=[base,...Object.values(children).flat()];const text=Object.fromEntries(all.map(p=>[p.postId,p.postId==='post'?'A conversation about building Open Social together.':p.postId==='one'?'What currency or platform are you trying to buy with?':p.postId==='two'?'I sent you 100 OSAT. Keep posting and contributing.':'A reply that stays in the original conversation.']));
const indexer={configured:false,post:async id=>all.find(p=>p.postId===id),replies:async(id,q)=>({items:(children[id]||[]).slice(0,q.limit),nextCursor:null})};
window.commentsFixture={services:{indexer,resolved:{network:'mainnet',deployment:{economy:'token-free'},sponsorUrls:[]}},vault:{account:'me',status:'unlocked',session:{identity:{account:'me'}}},text,publishing:{posts:[]},sent:[],experience:{chats:new Map(),openConversation:()=>{throw Error('Nested conversation opened');},openAssistant:()=>{},closeAssistant:()=>{}}};
window.commentsSetTheme=appearanceColor=>useSettings.getState().update({appearanceColor});window.commentsSetTheme('black');startAppearance(useSettings);
function App(){const[open,setOpen]=useState(false);return <MemoryRouter><div style={{padding:20,minHeight:1800}}><header className="topbar"><b>OpenSocial</b></header><article className="post"><h2>The Open Social feed</h2><p>A preserved feed underneath comments.</p><button id="open-comments" className="btn" onClick={()=>setOpen(true)}>Comments</button><input id="feed-draft" defaultValue="Keep this feed draft"/></article></div>{open&&<Suspense fallback={<p>Opening comments</p>}><Sheet target={{post:base}} onClose={()=>setOpen(false)}/></Suspense>}</MemoryRouter>};
createRoot(document.getElementById('root')!).render(<App/>);
`);
const server = await createServer({root:web,configFile:path.join(web,'vite.config.ts'),server:{host:'127.0.0.1',port:5177,strictPort:true},plugins:[{name:'comments-browser-fixture',enforce:'pre',resolveId(source,importer){
  if(!importer||!source.startsWith('.'))return;
  const absolute=path.resolve(path.dirname(importer.split('?')[0]),source).replace(/\.(tsx?|jsx?)$/,'');
  for(const[suffix,name]of Object.entries(mockPaths))if(absolute===path.join(web,'src')+suffix)return path.join(fixtureRoot,name);
}}]});
await server.listen();
const options={headless:true,args:['--no-sandbox']};
if(process.env.OSP_CHROMIUM_PATH)options.executablePath=process.env.OSP_CHROMIUM_PATH;
if(process.env.OSP_CHROMIUM_MODULE){const{default:binary}=await import(pathToFileURL(process.env.OSP_CHROMIUM_MODULE));options.executablePath=await binary.executablePath();options.args=binary.args;}
const browser=await chromium.launch(options);
const reports=[];
try{
 for(const size of [{width:360,height:800,theme:'green'},{width:393,height:852,theme:'black'},{width:320,height:640,theme:'classic-black'},{width:1366,height:900,theme:'white'}]){
  const context=await browser.newContext({viewport:size,isMobile:size.width<500,hasTouch:size.width<500});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.goto('http://127.0.0.1:5177/.comments-browser-fixture/index.html');
  await page.evaluate(theme=>window.commentsSetTheme(theme),size.theme);
  await page.locator('#open-comments').click();await page.locator('.conversation-sheet[open]').waitFor();
  await page.locator('.comment-thread-preview').first().waitFor();await page.locator('.comment-thread-preview').first().click();
  await page.locator('#conversation-comment-four').waitFor();
  assert.equal(await page.locator('.comment-thread-children .comment-thread-children').count(),0);
  await page.locator('#conversation-comment-four .comment-reply-reference').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'conversation-comment-three');
  await page.locator('#conversation-comment-three button[aria-label="Reply to comment"]').click();
  await page.locator('.conversation-editor-slot:not([hidden]) [role="textbox"]').waitFor();
  await page.locator('.conversation-editor-slot:not([hidden]) [role="textbox"]').fill('Draft for third comment');
  const measure=()=>page.evaluate(()=>{
   const box=sel=>{const el=document.querySelector(sel),b=el.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height,bottom:b.bottom,scroll:el.scrollHeight,client:el.clientHeight};};
   return{sheet:box('.conversation-sheet'),dock:box('.conversation-reply-dock'),actions:box('.conversation-editor-slot:not([hidden]) .composer-tools'),identity:box('.conversation-editor-slot:not([hidden]) .composer-identity'),editor:box('.conversation-editor-slot:not([hidden]) [role="textbox"]'),viewport:{height:visualViewport.height,width:visualViewport.width}};
  });
  const before=await measure();
  await page.locator('.conversation-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const after=await measure();
  assert.ok(Math.abs(before.dock.y-after.dock.y)<1,'dock moved with list scroll');
  assert.ok(after.actions.bottom<=after.viewport.height,'Post and Cancel fall below viewport');
  assert.ok(after.dock.height<260,'normal composer is too tall');
  assert.ok(after.identity.height<=46,'composer controls wrapped to multiple lines');
  assert.ok(after.editor.x+after.editor.width<=size.width,'editor overflows horizontally');
  await page.locator('.conversation-scroll').evaluate(el=>{el.scrollTop=0;});
  await page.locator('#conversation-comment-one .comment-replies-count').click();
  await page.locator('.conversation-replying-to').click();
  await page.locator('#conversation-comment-three').waitFor({state:'visible'});
  // Switching reply targets preserves the first draft and keeps every action in this sheet.
  await page.locator('.conversation-scroll').evaluate(el=>{el.scrollTop=0;});
  await page.locator('#conversation-comment-one button[aria-label="Reply to comment"]').click();
  await page.locator('.conversation-editor-slot:not([hidden]) [role="textbox"]').fill('Another draft');
  await page.locator('#conversation-comment-one .comment-replies-count').click();
  await page.locator('#conversation-comment-one .comment-replies-count').click();
  await page.locator('#conversation-comment-three button[aria-label="Reply to comment"]').click();
  assert.equal(await page.locator('.conversation-editor-slot:not([hidden]) [role="textbox"]').textContent(),'Draft for third comment');
  await page.locator('.conversation-editor-slot:not([hidden]) .composer-submit').click();
  assert.equal(await page.evaluate(()=>window.commentsFixture.sent[0].replyTo),'three');
  assert.equal(await page.evaluate(()=>window.commentsFixture.sent[0].text),'Draft for third comment');
  assert.equal(await page.locator('.conversation-sheet[open]').count(),1);
  // An explicit visualViewport resize reproduces the browser's keyboard frame.
  await page.locator('.conversation-compose-prompt').click();
  await page.evaluate(()=>{Object.defineProperty(window,'visualViewport',{configurable:true,value:Object.assign(new EventTarget(),{height:340,width:innerWidth,offsetTop:0})});});
  // Reopen to attach the production listener to the test viewport.
  await page.keyboard.press('Escape');await page.locator('#open-comments').click();
  await page.locator('.conversation-compose-prompt').click();
  const keyboard=await measure();
  assert.ok(keyboard.sheet.bottom<=340,'sheet is obscured by keyboard');
  assert.ok(keyboard.actions.bottom<=340,'send is obscured by keyboard');
  assert.ok(keyboard.dock.height<230,'keyboard composer is too tall');
  if(process.env.OSP_COMMENT_SCREENSHOT_DIR){await fs.mkdir(process.env.OSP_COMMENT_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.OSP_COMMENT_SCREENSHOT_DIR,`comments-${size.width}.png`)});}
  reports.push({size,composerHeight:before.dock.height,keyboardComposerHeight:keyboard.dock.height,sendBottom:keyboard.actions.bottom,errors});assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log(JSON.stringify(reports,null,2));
}finally{await browser.close();await server.close();await fs.rm(fixtureRoot,{recursive:true,force:true});}
