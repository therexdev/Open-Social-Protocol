import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../.."), webRoot = join(repo,"apps/web");
const require = createRequire(repo + "/package.json");
const { build } = await import(require.resolve("vite")), react = (await import(require.resolve("@vitejs/plugin-react"))).default;
const { chromium } = await import(process.env.OSP_PLAYWRIGHT_MODULE ?? "playwright");
const out = process.env.OSP_CHAT_SHARE_OUTPUT ?? await mkdtemp(join(tmpdir(),"osp-chat-share-browser-"));
await mkdir(out,{recursive:true});
const shared = `import {Signer} from "@osp/sdk";
export const session={identity:{account:Signer.fromSeed("local composer validation fixture").getAddress(),signer:{}},drafts:{load:async()=>({drafts:[]})}};
export const state=window.composerFixture={published:[],count:0};
export const services={resolved:{network:"mainnet",deployment:{economy:"token-free"},payment:"sponsor-only"},
 protocol:{deployment:{contracts:{publications:{address:session.identity.account}}},reads:{publications:{get_library_version:async()=>({version:1,external_media_version:1,post_visibility_version:1})}}},indexer:{configured:false}};`;
const replacements = new Map([
  ["/src/features/composer/PublishingProvider", `export const usePublishing=()=>({posts:[]});`],
  ["/src/vault/context", `export const useVault=select=>select({account:session.identity.account,session});export const useVaultStore=()=>({getState:()=>({session})});`],
  ["/src/api/services", `export const useServices=()=>services;export const useOptionalServices=()=>services;`],
  ["/src/features/session", `export const useCanAct=()=>({ok:true});export const useSession=()=>session;export const useSubmitContext=()=>undefined;`],
  ["/src/features/composer/usePublish", `export const usePublish=()=>({ready:true,start:async request=>{state.published.push({...request.draft,media:request.media});return request.draft;}});`],
  ["/src/api/mediaStorage", `export const usesExternalMedia=()=>true;`],
  ["/src/features/composer/archivePhoto", `export const stagePhoto=async media=>media;`],
  ["/src/features/media/MediaCapture", `export const readRecording=async file=>({file,mime:file.type,durationMs:1000});`],
  ["/src/features/media/hostedRecording", `export const uploadHostedRecording=async value=>({url:"osp-file:https://media.fixture/"+(++state.count),mime:value.mime,size:value.file.size,contentHash:new Uint8Array(32)});`],
  ["/src/features/media/videoPoster", `export const createVideoPoster=async()=>undefined;`],
]);
const originals = new Map();
const fixture = {
  name: "local-composer-fixtures",
  enforce: "pre",
  resolveId(source, importer) {
    if (source === "virtual:composer-shared") return "\0composer:shared";
    if (!importer || source.includes("?fixture-real") || !source.startsWith(".")) return;
    const absolute = resolve(dirname(importer.split("?")[0]),source).replace(/\.(ts|tsx)$/,"");
    const key = [...replacements.keys()].find(key => absolute === webRoot + key);
    if (key) { originals.set(key,absolute); return "\0composer:" + key; }
  },
  load(id) {
    if (id === "\0composer:shared") return shared;
    const key = id.replace("\0composer:","");
    if (replacements.has(key)) {
      const file = key.endsWith("/PublishingProvider") || key.endsWith("/context") || key.endsWith("/services") || key.endsWith("/MediaCapture") ? ".tsx" : ".ts";
      return `export * from ${JSON.stringify(originals.get(key) + file + "?fixture-real")};import {session,services,state} from "virtual:composer-shared";` + replacements.get(key);
    }
  },
};
const bundle = join(out,"harness");
await build({configFile:false,root:webRoot,plugins:[fixture,react()],build:{outDir:bundle,emptyOutDir:true,rollupOptions:{input:join(webRoot,"validation/chat-share.html")}}});
const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".wasm":"application/wasm",".svg":"image/svg+xml"};
const server=createServer(async(req,res)=>{const filename=join(bundle,new URL(req.url,"http://localhost").pathname);try{res.writeHead(200,{"content-type":mime[extname(filename)]??"application/octet-stream"});res.end(await readFile(filename));}catch{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const url=`http://127.0.0.1:${server.address().port}/validation/chat-share.html`;
const runtime=process.env.OSP_CHROMIUM_MODULE?(await import(process.env.OSP_CHROMIUM_MODULE)).default:undefined;
const browser=await chromium.launch({headless:true,...(runtime?{executablePath:await runtime.executablePath(),args:runtime.args}:process.env.OSP_CHROMIUM_EXECUTABLE?{executablePath:process.env.OSP_CHROMIUM_EXECUTABLE,args:["--no-sandbox"]}:{})});
const errors=[],checks=[];
const page=await browser.newPage({viewport:{width:1366,height:950},serviceWorkers:"block"});
page.on("pageerror",error=>errors.push(error.message));
page.setDefaultTimeout(20000);
async function check(name,run){await run();checks.push(name);console.log("PASS",name);}

async function open(variant,width=1366){
  await page.setViewportSize({width,height:width<800?844:950});await page.goto(url+`?variant=${variant}`);
  await page.getByRole("button",{name:/Actions for message/}).click();
  await page.getByRole("menuitem",{name:"Post to Open Social",exact:true}).waitFor();
}
async function share(){await page.getByRole("menuitem",{name:"Post to Open Social",exact:true}).click();await page.getByRole("textbox",{name:"Write a post",exact:true}).waitFor();}
try{
  await check("desktop action menu fits and keeps the full accessible action name",async()=>{
    await open("public");const action=page.getByRole("menuitem",{name:"Post to Open Social",exact:true});assert.equal(await action.innerText(),"Post");
    await page.screenshot({path:join(out,"share-chat-desktop-menu.png")});
    for(const box of await page.getByRole("menuitem").all()) {const r=await box.boundingBox();assert(r&&r.x>=0&&r.x+r.width<=1366);}
  });
  await check("public message opens the actual post composer with its attribution and join URL",async()=>{
    await share();const text=await page.getByRole("textbox",{name:"Write a post",exact:true}).innerText();
    assert(text.includes("A good idea can start in a chat."));assert(text.includes("Posted in Open Social Builders Chat. Join the Conversation: "));
    assert(text.includes("/chats?join="+"a".repeat(43)+"&channel="));assert.equal(await page.evaluate(()=>window.composerFixture.published.length),0);
    await page.screenshot({path:join(out,"shared-chat-desktop-composer.png")});
  });
  await check("the message stays editable and nothing publishes until Post is selected",async()=>{
    const editor=page.getByRole("textbox",{name:"Write a post",exact:true});await editor.press("Control+Home");await editor.press("Enter");await editor.press("ArrowUp");await page.keyboard.type("My comment on this conversation.");
    await page.getByRole("button",{name:"Post",exact:true}).click();await page.getByText("Post queued",{exact:true}).waitFor();
    const posts=await page.evaluate(()=>window.composerFixture.published);assert.equal(posts.length,1);assert(posts[0].text.includes("My comment on this conversation."));assert(posts[0].text.includes("Join the Conversation"));
  });
  for(const variant of ["private","restricted","no-link"]){
    await check(`${variant} messages omit invitations`,async()=>{await open(variant,390);await share();const text=await page.getByRole("textbox",{name:"Write a post",exact:true}).innerText();assert(text.endsWith("Posted in Open Social Builders Chat."));assert(!text.includes("Join the Conversation"));if(variant!=="no-link")assert.equal(await page.evaluate(()=>window.shareFixture.reads.length),0);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));});
  }
  await check("mobile press and hold opens the action menu and it fits a 320px viewport",async()=>{
    await page.setViewportSize({width:320,height:740});await page.goto(url+"?variant=public");const bubble=page.locator(".chat-message-text");const r=await bubble.boundingBox();await page.mouse.move(r.x+20,r.y+20);await page.mouse.down();
    await page.getByRole("menuitem",{name:"Post to Open Social",exact:true}).waitFor();await page.mouse.up();
    const items=page.getByRole("menuitem");for(const item of await items.all()){const bounds=await item.boundingBox();assert(bounds&&bounds.x>=0&&bounds.x+bounds.width<=320);}
    await page.screenshot({path:join(out,"share-chat-mobile-menu.png")});await share();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
  await check("chat media is copied into the compact media composer without keys or private URLs",async()=>{
    await open("media",390);await share();await page.getByRole("button",{name:"Edit Media",exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('button[type=submit]').disabled);
    assert.equal(await page.locator(".composer-media-thumb img").count(),1);await page.screenshot({path:join(out,"shared-chat-mobile-media.png"),fullPage:true});
    await page.getByRole("button",{name:"Post",exact:true}).click();await page.getByText("Post queued",{exact:true}).waitFor();
    const post=await page.evaluate(()=>window.composerFixture.published[0]);assert.equal(post.media.length,1);assert(!JSON.stringify(post).includes("private"));
  });
  await check("classic themes keep the same sharing flow",async()=>{await page.goto(url+"?variant=private&theme=classic-black");await page.getByRole("button",{name:/Actions for message/}).click();await share();assert.equal(await page.evaluate(()=>document.documentElement.dataset.appearance),"classic-black");assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));});
  assert.deepEqual(errors,[]);await writeFile(join(out,"results.json"),JSON.stringify({checks,errors},null,2));console.log("Chat sharing browser checks passed: "+checks.length);
}catch(error){await page.screenshot({path:join(out,"failure.png"),fullPage:true});await writeFile(join(out,"failure.json"),JSON.stringify({message:error.message,stack:error.stack,checks,errors},null,2));throw error;}finally{await browser.close();server.close();}
