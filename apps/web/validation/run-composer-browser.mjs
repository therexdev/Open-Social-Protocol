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
const out = process.env.OSP_COMPOSER_OUTPUT ?? await mkdtemp(join(tmpdir(),"osp-composer-browser-"));
await mkdir(out,{recursive:true});
const shared = `import {Signer} from "@osp/sdk";
export const session={identity:{account:Signer.fromSeed("local composer validation fixture").getAddress(),signer:{}}};
export const state=window.composerFixture={published:[],count:0};
export const services={resolved:{network:"mainnet",deployment:{economy:"token-free"},payment:"sponsor-only"},
 protocol:{deployment:{contracts:{publications:{address:session.identity.account}}},reads:{publications:{get_library_version:async()=>({version:1,external_media_version:1,post_visibility_version:1})}}},indexer:{configured:false}};`;
const replacements = new Map([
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
      const file = key.endsWith("/context") || key.endsWith("/services") || key.endsWith("/MediaCapture") ? ".tsx" : ".ts";
      return `export * from ${JSON.stringify(originals.get(key) + file + "?fixture-real")};import {session,services,state} from "virtual:composer-shared";` + replacements.get(key);
    }
  },
};
const bundle = join(out,"harness");
await build({configFile:false,root:webRoot,plugins:[fixture,react()],build:{outDir:bundle,emptyOutDir:true,rollupOptions:{input:join(webRoot,"validation/composer.html")}}});
const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".wasm":"application/wasm",".svg":"image/svg+xml"};
const server=createServer(async(req,res)=>{const filename=join(bundle,new URL(req.url,"http://localhost").pathname);try{res.writeHead(200,{"content-type":mime[extname(filename)]??"application/octet-stream"});res.end(await readFile(filename));}catch{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const url=`http://127.0.0.1:${server.address().port}/validation/composer.html`;
const runtime=process.env.OSP_CHROMIUM_MODULE?(await import(process.env.OSP_CHROMIUM_MODULE)).default:undefined;
const browser=await chromium.launch({headless:true,...(runtime?{executablePath:await runtime.executablePath(),args:runtime.args}:process.env.OSP_CHROMIUM_EXECUTABLE?{executablePath:process.env.OSP_CHROMIUM_EXECUTABLE,args:["--no-sandbox"]}:{})});
const errors=[],checks=[];
const page=await browser.newPage({viewport:{width:1366,height:950},serviceWorkers:"block"});
page.on("pageerror",error=>errors.push(error.message));
page.setDefaultTimeout(20000);
async function check(name,run){await run();checks.push(name);console.log("PASS",name);}
async function uploads(count,video=false){
  const png=await page.evaluate(()=>{const canvas=document.createElement("canvas");canvas.width=640;canvas.height=400;const ctx=canvas.getContext("2d");const fill=ctx.createLinearGradient(0,0,640,400);fill.addColorStop(0,"#1e8c91");fill.addColorStop(1,"#d1dc93");ctx.fillStyle=fill;ctx.fillRect(0,0,640,400);ctx.fillStyle="#ffffff99";ctx.beginPath();ctx.arc(480,110,52,0,Math.PI*2);ctx.fill();ctx.fillStyle="#123c54";ctx.beginPath();ctx.moveTo(0,400);ctx.lineTo(220,140);ctx.lineTo(460,400);ctx.fill();return canvas.toDataURL("image/png").split(",")[1];});
  const files=Array.from({length:count-(video?1:0)},(_,i)=>({name:`artwork-${i+1}.png`,mimeType:"image/png",buffer:Buffer.from(png,"base64")}));
  if(video)files.push({name:"studio-video.mp4",mimeType:"video/mp4",buffer:Buffer.from("local fixture")});
  await page.getByLabel("Choose post attachments").setInputFiles(files);
  await page.getByText(`${count} attachments`,{exact:true}).waitFor();
  await page.getByRole("button",{name:"Post",exact:true}).waitFor();
  await page.waitForFunction(()=>!document.querySelector('button[type="submit"]').disabled);
}
try{
  await page.goto(url);await page.getByRole("textbox",{name:"Write a post",exact:true}).waitFor();
  await uploads(7,true);
  await check("mixed uploads leave a compact post composer without media fields",async()=>{
    assert.equal(await page.locator(".composer-media-thumb").count(),3);
    assert.equal(await page.locator(".composer-media-more").innerText(),"+4");
    assert.equal(await page.locator(".media-edit-dialog,textarea[aria-label^='Caption']").count(),0);
    assert.equal(await page.getByRole("button",{name:"Edit Media",exact:true}).count(),1);
    await page.screenshot({path:join(out,"composer-desktop.png"),fullPage:true});
  });
  await page.getByRole("button",{name:"Edit Media",exact:true}).click();
  await check("Edit Media opens a native modal with its own scrolling media feed",async()=>{
    assert(await page.locator(".media-edit-dialog").evaluate(dialog=>dialog.matches(":modal")));
    assert.equal(await page.locator(".media-edit-dialog .media-edit-item").count(),7);
    assert.equal(await page.locator("form .media-edit-item").count(),0);
    assert.equal(await page.evaluate(()=>document.body.style.overflow),"hidden");
    await page.screenshot({path:join(out,"edit-media-desktop.png")});
  });
  await page.getByRole("textbox",{name:"Caption for media 2",exact:true}).fill("My second artwork");
  await page.getByRole("button",{name:"Move media 2 earlier",exact:true}).click();
  assert.equal(await page.getByRole("textbox",{name:"Caption for media 1",exact:true}).inputValue(),"My second artwork");
  await page.getByRole("button",{name:"Done",exact:true}).click();
  await check("Done preserves captions and ordering while returning to the same normal post",async()=>{
    assert.equal(await page.locator(".media-edit-dialog").count(),0);
    assert(await page.getByRole("button",{name:"Edit Media",exact:true}).evaluate(button=>document.activeElement===button));
    await page.getByRole("textbox",{name:"Write a post",exact:true}).fill("Opening paragraph");
    await page.keyboard.press("End");await page.keyboard.press("Enter");await page.keyboard.press("Enter");await page.keyboard.type("Closing paragraph");
  });
  await check("Insert media places an attachment between authored paragraphs",async()=>{
    await page.evaluate(()=>{const editor=document.querySelector(".tiptap").editor;editor.commands.setContent("Opening paragraph\n\nClosing paragraph",{contentType:"markdown"});editor.commands.setTextSelection(18);});
    await page.locator(".insert-media-picker > summary").click();await page.locator(".insert-media-picker").getByRole("button",{name:"Media 1",exact:true}).click();
    assert.equal(await page.locator(".tiptap [data-osp-media]").count(),1);
    const text=await page.evaluate(()=>document.querySelector(".tiptap").editor.getMarkdown());
    assert(text.indexOf("Opening paragraph")<text.indexOf("[[osp-media:"));assert(text.indexOf("[[osp-media:")<text.indexOf("Closing paragraph"));
  });
  await page.getByRole("button",{name:"Post",exact:true}).click();
  await check("publishing retains the post body, inline media and independent captions",async()=>{
    await page.waitForFunction(()=>window.composerFixture.published.length===1);
    const record=await page.evaluate(()=>window.composerFixture.published[0]);
    assert(record.text.includes("Opening paragraph")&&record.text.includes("Closing paragraph")&&record.text.includes("[[osp-media:"));
    assert.equal(record.media.length,7);assert.equal(record.media[0].caption,"My second artwork");
    assert.equal(new Set(record.media.map(item=>item.id)).size,7);
  });
  await page.setViewportSize({width:390,height:844});await uploads(6);
  await page.screenshot({path:join(out,"composer-mobile.png"),fullPage:true});
  await page.getByRole("button",{name:"Edit Media",exact:true}).click();
  await check("mobile Edit Media occupies the viewport with a fixed Done action and a scrolling feed",async()=>{
    const rect=await page.locator(".media-edit-dialog").boundingBox();assert(rect&&Math.abs(rect.x)<1&&Math.abs(rect.y)<1&&rect.width===390&&rect.height===844);
    const before=await page.getByRole("button",{name:"Done",exact:true}).boundingBox();
    await page.locator(".media-edit-feed").evaluate(feed=>feed.scrollTop=feed.scrollHeight);
    const after=await page.getByRole("button",{name:"Done",exact:true}).boundingBox();assert.equal(before.y,after.y);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator(".media-edit-feed").evaluate(feed=>feed.scrollTop=0);
    await page.screenshot({path:join(out,"edit-media-mobile.png")});
    await page.keyboard.press("Escape");assert.equal(await page.locator(".media-edit-dialog").count(),0);
  });
  await page.reload();await page.getByRole("textbox",{name:"Write a post",exact:true}).waitFor();await uploads(50);
  await check("fifty uploads never expose fifty fields in the post composer",async()=>{
    assert.equal(await page.locator(".composer-media-thumb").count(),3);assert.equal(await page.locator(".composer-media-more").innerText(),"+47");
    assert.equal(await page.locator(".media-edit-dialog,textarea").count(),0);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:join(out,"fifty-uploads-mobile.png"),fullPage:true});
  });
  await check("no unhandled browser exceptions",async()=>assert.deepEqual(errors,[]));
  await writeFile(join(out,"composer-results.json"),JSON.stringify({checks,errors},null,2));
  console.log("Browser validation artifacts:",out);
}catch(error){await page.screenshot({path:join(out,"composer-failure.png"),fullPage:true});console.error(error.stack);console.error("Browser exceptions:",errors);process.exitCode=1;}
finally{await browser.close();server.close();}
