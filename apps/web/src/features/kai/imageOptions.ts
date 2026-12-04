export const IMAGE_SIZES = [
  {size:"1024x1024",label:"Square · 1024 × 1024"},
  {size:"1536x1024",label:"Landscape · 1536 × 1024"},
  {size:"1024x1536",label:"Portrait · 1024 × 1536"},
  {size:"2048x1152",label:"Widescreen · 2048 × 1152"},
  {size:"1152x2048",label:"Story · 1152 × 2048"},
  {size:"2048x2048",label:"Large square · 2048 × 2048"},
  {size:"3072x2048",label:"Large landscape · 3072 × 2048"},
  {size:"2048x3072",label:"Large portrait · 2048 × 3072"},
];
export interface ImageOptions {size?:string;reference?:string;maxCharge?:string}
export function imageAtoms(size="1024x1024",reference=false){
  if(!IMAGE_SIZES.some(s=>s.size===size))throw Error("Choose a supported image size.");
  const [w,h]=size.split("x").map(Number),extra=BigInt(Math.max(0,w!*h!-1048576));
  return String(((1400000n+(reference?100000n:0n))*1048576n*5n+extra*100000n*5n+4194303n)/4194304n);
}
/** Decode locally, discard metadata, and bound one reference for the encrypted request journal. */
export async function prepareImageReference(file:File):Promise<string>{
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>20*1024*1024)throw Error("Choose a PNG, JPEG or WebP image up to 20 MB.");
  const url=URL.createObjectURL(file),image=new Image();
  try{
    image.src=url;await image.decode();
    if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>24_000_000)throw Error("Choose a reference up to 24 megapixels.");
    const canvas=document.createElement("canvas"),context=canvas.getContext("2d");if(!context)throw Error("This browser cannot prepare the reference image.");
    let scale=Math.min(1,1024/image.naturalWidth,1024/image.naturalHeight);
    for(let attempt=0;attempt<12;attempt++){
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));context.drawImage(image,0,0,canvas.width,canvas.height);
      const b64=canvas.toDataURL("image/png").split(",")[1]!;if(b64.length<=700000)return b64;scale*=.8;
    }
    throw Error("This reference could not be prepared. Choose a smaller image.");
  }finally{URL.revokeObjectURL(url);}
}
