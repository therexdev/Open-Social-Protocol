import {describe,it,expect} from "vitest";
import {parsePreview,previewUrl,publicAddress,fetchPublic,previewClientIp} from "./linkPreview.js";
describe("link previews",()=>{
 it("counts nginx clients separately without trusting public clients to spoof their address",()=>{
  expect(previewClientIp({ip:"172.18.0.1",headers:{"x-forwarded-for":"1.1.1.1, 8.8.8.8"}})).toBe("8.8.8.8");
  expect(previewClientIp({ip:"9.9.9.9",headers:{"x-forwarded-for":"8.8.8.8"}})).toBe("9.9.9.9");
 });
 it("extracts Open Graph and Twitter fallbacks as text with resolved image URLs",()=>{
  expect(parsePreview('<title>Fallback</title><meta content="Tea &amp; coffee" property="og:title"><meta name="twitter:description" content="A nice page"><meta property="og:image" content="/cover.jpg">',"https://example.com/start","https://example.com/news/article")).toEqual({url:"https://example.com/start",title:"Tea & coffee",description:"A nice page",siteName:"example.com",image:"https://example.com/cover.jpg"});
 });
 it("rejects local, reserved, mapped and credentialled targets",async()=>{
  for(const ip of ["127.0.0.1","0.0.0.0","10.0.0.1","169.254.169.254","172.16.4.1","192.168.1.1","::1","::ffff:127.0.0.1","fc00::1","fe80::1","100.64.0.1","224.0.0.1"])expect(publicAddress(ip),ip).toBe(false);
  expect(publicAddress("8.8.8.8")).toBe(true);
  for(const url of ["file:///etc/passwd","http://localhost/","https://user:pass@example.com/","http://example.com:8080/","http://server.internal/"])expect(()=>previewUrl(url)).toThrow();
  await expect(fetchPublic("http://127.0.0.1/","text/html")).rejects.toThrow(/Private network/);
 });
 it("never turns unsafe image schemes into executable content",()=>{expect(parsePreview('<meta property="og:image" content="javascript:alert(1)"><meta property="og:title" content="&lt;script&gt;">',"https://example.com/","https://example.com/")).toEqual({url:"https://example.com/",title:"<script>",description:"",siteName:"example.com"});});
});
