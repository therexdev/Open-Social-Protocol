import {useState} from 'react';
const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=1024;
const context=canvas.getContext('2d')!;const fill=context.createLinearGradient(0,0,1024,1024);fill.addColorStop(0,'#174b41');fill.addColorStop(1,'#9de6c4');context.fillStyle=fill;context.fillRect(0,0,1024,1024);
const saved={id:'fixture-image',prompt:'Synthetic image for browser validation',dataUri:canvas.toDataURL(),size:'1024x1024',model:'akash-flux2-klein-4b',createdAt:1796400000000};
const requests:any[]=[];
const client={state:{lastImage:saved},chatBusy:false,capabilities:{imageGalleryVersion:1},listImages:async()=>({images:[saved],nextCursor:null}),readImage:async()=>saved,importLastImage:async()=>{},generateImage:async(prompt:string,linked:boolean,options:any)=>{requests.push({prompt,linked,...options});client.state.lastImage={...saved,prompt,size:options.size};},deleteImage:async()=>{}};
(window as any).validation={requests};
export function useKai(){const [,update]=useState(0);return {client,overview:{imageModels:[{model:'akash-flux2-klein-4b',available:true,imageEditingVersion:1}]},loading:false,refreshing:false,refresh:async()=>{},redraw:()=>update(n=>n+1)};}
