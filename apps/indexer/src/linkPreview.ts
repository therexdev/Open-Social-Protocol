import {lookup} from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import ipaddr from "ipaddr.js";
import {parse} from "parse5";
import sharp from "sharp";
import type {FastifyInstance,FastifyRequest} from "fastify";

export function publicAddress(address:string){try{return ipaddr.process(address).range()==="unicast";}catch{return false;}}
export function previewClientIp(req:Pick<FastifyRequest,"ip"|"headers">){
  // Our loopback-bound container is behind nginx, which appends its actual peer.
  // Never trust a client-supplied forwarding header on a direct public connection.
  try{if(["loopback","private","uniqueLocal"].includes(ipaddr.process(req.ip).range())){const value=String(req.headers["x-forwarded-for"]??"").split(",").at(-1)?.trim();if(value&&publicAddress(value))return value;}}catch{}
  return req.ip;
}
export function previewUrl(value:string){
  const u=new URL(value);if(value.length>2048||!["https:","http:"].includes(u.protocol)||u.username||u.password||u.port||!u.hostname.includes(".")||u.hostname.endsWith(".local")||u.hostname.endsWith(".internal"))throw Error("Invalid link");
  u.hash="";return u;
}
/** Resolve once per hop and pin that address to the socket to prevent DNS rebinding. */
export async function fetchPublic(value:string,accept:string,maxBytes=768*1024,deadline=Date.now()+8000,hop=0):Promise<{bytes:Buffer;url:string;type:string}>{
  if(hop>3||Date.now()>=deadline)throw Error("Link timed out");
  const url=previewUrl(value),addresses=await Promise.race([lookup(url.hostname,{all:true}),new Promise<never>((_,reject)=>{const t=setTimeout(()=>reject(Error("DNS timed out")),Math.max(1,deadline-Date.now()));t.unref();})]);
  if(!addresses.length||addresses.some(a=>!publicAddress(a.address)))throw Error("Private network links are not supported");
  const address=addresses[0]!;
  return new Promise((resolve,reject)=>{
    const request=(url.protocol==="https:"?https:http).get(url,{agent:false,headers:{"User-Agent":"OpenSocial-LinkPreview/1.0",Accept:accept,"Accept-Encoding":"identity"},lookup:(_host,options,callback)=>{
      // Node may request all addresses for Happy Eyeballs.
      if((options as any).all)(callback as any)(null,[address]);else (callback as any)(null,address.address,address.family);
    }},response=>{
      const status=response.statusCode??500;
      if([301,302,303,307,308].includes(status)&&response.headers.location){response.destroy();clearTimeout(timer);resolve(fetchPublic(new URL(response.headers.location,url).href,accept,maxBytes,deadline,hop+1));return;}
      if(status!==200){response.destroy();reject(Error("Page unavailable"));return;}
      const type=String(response.headers["content-type"]??"").split(";")[0]!.toLowerCase();
      if(accept.startsWith("text/")&&!['text/html','application/xhtml+xml'].includes(type)||accept.startsWith("image/")&&!['image/png','image/jpeg','image/webp','image/gif'].includes(type)){response.destroy();reject(Error("Unsupported preview"));return;}
      let length=0;const chunks:Buffer[]=[];
      response.on("data",chunk=>{length+=chunk.length;if(length>maxBytes){request.destroy(Error("Preview too large"));return;}chunks.push(chunk);});
      response.on("end",()=>{clearTimeout(timer);resolve({bytes:Buffer.concat(chunks),url:url.href,type});});response.on("error",reject);
    });
    const timer=setTimeout(()=>request.destroy(Error("Link timed out")),Math.max(1,deadline-Date.now()));timer.unref();
    request.on("error",e=>{clearTimeout(timer);reject(e);});request.on("close",()=>clearTimeout(timer));
  });
}
export function parsePreview(html:string,original:string,final:string){
  const doc=parse(html),meta=new Map<string,string>();let title="";
  function visit(node:any){
    if(node.tagName==="meta"){const attrs=Object.fromEntries(node.attrs.map((a:any)=>[a.name.toLowerCase(),a.value]));const key=(attrs.property||attrs.name||"").toLowerCase();if(!meta.has(key)&&attrs.content)meta.set(key,attrs.content);}
    if(node.tagName==="title")title=(node.childNodes??[]).map((n:any)=>n.value??"").join("");
    for(const child of node.childNodes??[])visit(child);
  }visit(doc);
  const clean=(s:string|undefined,n:number)=>(s??"").replace(/[\x00-\x1f\x7f]/g," ").replace(/\s+/g," ").trim().slice(0,n);
  let image:string|undefined;try{image=previewUrl(new URL(meta.get("og:image:secure_url")||meta.get("og:image")||meta.get("twitter:image")||"",final).href).href;}catch{}
  if(!meta.get("og:image")&&!meta.get("og:image:secure_url")&&!meta.get("twitter:image"))image=undefined;
  return {url:previewUrl(original).href,title:clean(meta.get("og:title")||meta.get("twitter:title")||title,240)||new URL(final).hostname,description:clean(meta.get("og:description")||meta.get("twitter:description")||meta.get("description"),500),siteName:clean(meta.get("og:site_name"),80)||new URL(final).hostname,...(image&&{image})};
}
export function registerLinkPreviews(app:FastifyInstance){
  const cache=new Map<string,{expires:number;value:unknown}>(),rates=new Map<string,{at:number;count:number}>();let active=0;
  async function limited<T>(ip:string,run:()=>Promise<T>):Promise<T>{
    const now=Date.now(),old=rates.get(ip),entry=old&&now-old.at<60000?old:{at:now,count:0};
    if(++entry.count>60||active>=8)throw Object.assign(Error("Preview busy"),{statusCode:429});
    if(rates.size>5000)rates.clear();rates.set(ip,entry);active++;try{return await run();}finally{active--;}
  }
  app.get('/v1/link-preview',async(req,reply)=>{
    try{
      const url=previewUrl(String((req.query as any).url??"")).href,old=cache.get(url);if(old&&old.expires>Date.now())return old.value;
      return await limited(previewClientIp(req),async()=>{const page=await fetchPublic(url,'text/html');const value=parsePreview(page.bytes.toString('utf8'),url,page.url);if(cache.size>=1000)cache.delete(cache.keys().next().value!);cache.set(url,{expires:Date.now()+3600000,value});return value;});
    }catch{return reply.code(422).send({error:"No preview available"});}
  });
  app.get('/v1/link-preview/image',async(req,reply)=>{
    try{return await limited(previewClientIp(req),async()=>{const source=await fetchPublic(String((req.query as any).url??""),'image/*',4*1024*1024);const image=await sharp(source.bytes,{limitInputPixels:20000000,animated:false}).rotate().resize(800,450,{fit:'inside',withoutEnlargement:true}).webp({quality:80}).toBuffer();return reply.type('image/webp').header('Cache-Control','public, max-age=3600').header('X-Content-Type-Options','nosniff').send(image);});}
    catch{return reply.code(404).send();}
  });
}
