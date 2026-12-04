import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { S3Client,PutObjectCommand } from "@aws-sdk/client-s3";
import { identityAbi } from "@osp/proto";
import { createChatServer } from "./server.js";
import { KoinosChatLedger } from "./ledger.js";
const env=process.env;
const secret=(key:string)=>env[`${key}_FILE`]?readFileSync(env[`${key}_FILE`]!,"utf8").trim():env[key]?.trim();
const manifest=JSON.parse(readFileSync(resolve(env.OSP_CHAT_DEPLOYMENT??"deployments/chat-groups/mainnet.json"),"utf8"));
const wif=secret("OSP_CHAT_PAYER_WIF");if(!wif)throw Error("Configure a dedicated OSP_CHAT_PAYER_WIF_FILE; do not share a payer with another signing service.");
const rpc=(env.OSP_CHAT_RPC??manifest.rpc.join(",")).split(",").map((s:string)=>s.trim()).filter(Boolean);
const ledger=new KoinosChatLedger(manifest.chainId,manifest.contract,rpc,manifest.identity,identityAbi,wif,env.OSP_CHAT_SPONSOR_URL?.trim());
await ledger.ready();
const publicUrl=env.OSP_MEDIA_R2_PUBLIC_URL?.replace(/\/+$/,"");
let s3:S3Client|undefined,writeObject:((b:Uint8Array,d:string)=>Promise<string>)|undefined,readObject:((location:string)=>Promise<Uint8Array>)|undefined;
if(env.OSP_CHAT_STORAGE==="r2"){
  const account=env.OSP_MEDIA_R2_ACCOUNT_ID,bucket=env.OSP_MEDIA_R2_BUCKET,accessKeyId=secret("OSP_MEDIA_R2_ACCESS_KEY_ID"),secretAccessKey=secret("OSP_MEDIA_R2_SECRET_ACCESS_KEY");
  if(!account||!bucket||!accessKeyId||!secretAccessKey||!publicUrl||!publicUrl.startsWith("https://"))throw Error("Configure the existing R2 media environment variables for chat attachments.");
  s3=new S3Client({region:"auto",endpoint:`https://${account}.r2.cloudflarestorage.com`,credentials:{accessKeyId,secretAccessKey},maxAttempts:3,requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED"});
  writeObject=async(bytes,digest)=>{const key=`osp-chat/${manifest.contract}/${digest.replace(/=/g,"")}`;await s3!.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:"application/octet-stream",CacheControl:"public, max-age=31536000, immutable"}),{abortSignal:AbortSignal.timeout(120000)});return `${publicUrl}/${key}`;};
  readObject=async location=>{if(!location.startsWith(`${publicUrl}/osp-chat/${manifest.contract}/`))throw Error("Invalid attachment storage URL");const r=await fetch(location,{signal:AbortSignal.timeout(60000),redirect:"error"});if(!r.ok)throw Error("Attachment storage is unavailable");return new Uint8Array(await r.arrayBuffer());};
}
const vapidPublic=secret("OSP_PUSH_PUBLIC_KEY"),vapidPrivate=secret("OSP_PUSH_PRIVATE_KEY");
const push=vapidPublic&&vapidPrivate?{publicKey:vapidPublic,privateKey:vapidPrivate,subject:env.OSP_PUSH_SUBJECT??"https://opensocial.online",indexerUrl:env.OSP_PUSH_INDEXER_URL,indexerToken:secret("OSP_PUSH_DELIVERY_TOKEN")}:undefined;
const {app}=await createChatServer({push,db:env.OSP_CHAT_DB??"data/chat-mainnet.sqlite",files:env.OSP_CHAT_FILES??"data/chat-files",ledger,origins:(env.OSP_CHAT_ORIGINS??"https://opensocial.online,https://www.opensocial.online").split(",").map(s=>s.trim()),maxFileBytes:Number(env.OSP_CHAT_MAX_FILE_BYTES??268435456),writeObject,readObject});
await app.listen({host:env.OSP_CHAT_HOST??"127.0.0.1",port:Number(env.OSP_CHAT_PORT??8792)});
console.log(`Open Social chat listening on ${env.OSP_CHAT_HOST??"127.0.0.1"}:${env.OSP_CHAT_PORT??8792}; payer ${ledger.payer.getAddress()}; funding: ${ledger.funding}; encrypted attachments: ${s3?"R2":"disk"}`);
const shutdown=async()=>{await app.close();s3?.destroy();process.exit(0);};process.on("SIGTERM",shutdown);process.on("SIGINT",shutdown);
