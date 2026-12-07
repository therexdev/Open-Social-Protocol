import { prepareImageReference } from "./imageOptions";
export interface ChatAttachment {id:string;name:string;kind:"image"|"document";reference?:string;text?:string}
export function imageIntent(prompt:string,reference=false):boolean{
  if(reference)return true;
  const text=prompt.trim().toLowerCase();
  if(/^(?:how|why|what|can you explain|explain|tell me)\b/.test(text)&&!/\b(?:generate|create|draw|paint|illustrate)\b/.test(text))return false;
  return /\b(?:generate|create|make|draw|paint|illustrate|design|render|sketch)\b[\s\S]*\b(?:image|picture|photo|photograph|cartoon|illustration|artwork|drawing|painting|logo|poster)\b/.test(text)||/^(?:(?:an?|the)\s+)?(?:image|picture|photo|cartoon|illustration|drawing|painting)\s+(?:of|showing|with)\b/.test(text)||/^draw\s+(?:me\s+)?(?:an?\s+)?\S/.test(text);
}
export function promptImageSize(prompt:string):string{
  const high=/\b(?:high[ -]?(?:def(?:inition)?|res(?:olution)?)|hd|4k|large|higher resolution)\b/i.test(prompt);
  if(/\b(?:portrait|vertical|long|tall)\b/i.test(prompt))return high?"2048x3072":"1024x1536";
  if(/\b(?:landscape|horizontal|wide(?:screen)?)\b/i.test(prompt))return high?"3072x2048":"1536x1024";
  return high?"2048x2048":"1024x1024";
}
export async function prepareChatAttachment(file:File):Promise<ChatAttachment>{
 const base={id:crypto.randomUUID(),name:file.name.slice(0,180)};
 if(file.type.startsWith("image/"))return {...base,kind:"image",reference:await prepareImageReference(file)};
 if(file.size>20*1024*1024)throw Error("Choose a document up to 20 MB.");
 let text:string;
 if(/\.pdf$/i.test(file.name)||file.type==="application/pdf"){
  const pdf=await import("pdfjs-dist/legacy/build/pdf.mjs"),worker=await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");pdf.GlobalWorkerOptions.workerSrc=worker.default;
  const document=await pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:true}).promise;
  try{const pages:string[]=[];for(let i=1;i<=Math.min(100,document.numPages);i++){const page=await document.getPage(i),content=await page.getTextContent();pages.push(content.items.map(item=>"str"in item?item.str:"").join(" "));if(pages.join("\n").length>200000)break;}text=pages.join("\n\n");}finally{await document.destroy();}
 }else if(/\.docx$/i.test(file.name)){
  const {unzipSync,strFromU8}=await import("fflate");let total=0;
  const entries=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>{if(entry.name!=="word/document.xml")return false;total+=entry.originalSize;if(total>8*1024*1024)throw Error("This document is too large to read.");return true;}});
  if(!entries["word/document.xml"])throw Error("This Word document could not be read.");
  const document=new DOMParser().parseFromString(strFromU8(entries["word/document.xml"]),"application/xml");text=Array.from(document.getElementsByTagName("w:p"),paragraph=>paragraph.textContent ?? "").join("\n");
 }else if(file.type.startsWith("text/")||/\.(?:txt|md|csv|json|log|html|xml)$/i.test(file.name))text=await file.text();
 else throw Error("Choose an image, PDF, Word document, or text file.");
 if(!text.trim())throw Error("This document has no readable text. For scanned PDFs, upload the page as an image.");
 if(text.length>200000)throw Error("This document has too much text. Choose a shorter document or excerpt.");
 return {...base,kind:"document",text};
}
