import {readFileSync,mkdirSync,lstatSync} from "node:fs";
import {resolve,join} from "node:path";
import {Signer} from "koilib";
import {loadDeployment} from "@osp/sdk";
import {ChainMemberLedger} from "./ledger.js";
import {createMemberServer} from "./server.js";
import {MembershipPriceOracle} from "./pricing/oracle.cjs";
const env=process.env,state=resolve(env.OSP_MEMBERS_STATE??"data/members");mkdirSync(state,{recursive:true,mode:0o700});
const deployment=loadDeployment(JSON.parse(readFileSync(env.OSP_MEMBERS_DEPLOYMENT??"deployments/mainnet.json","utf8")));
const rpc=(env.OSP_MEMBERS_RPC??"https://api.koinos.io,https://api.koinosblocks.com").split(",").map(v=>v.trim()).filter(Boolean);
if(env.OSP_MEMBERS_QUOTE_WIF_FILE){const stat=lstatSync(env.OSP_MEMBERS_QUOTE_WIF_FILE);if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||(stat.mode&0o077)||stat.uid!==process.getuid?.())throw Error("Protected Open Social service-owned quote key required");}
const wif=env.OSP_MEMBERS_QUOTE_WIF_FILE?readFileSync(env.OSP_MEMBERS_QUOTE_WIF_FILE,"utf8").trim():undefined;
const signer=wif?Signer.fromWif(wif):undefined;
if(signer?.getAddress()==="1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K")throw Error("The KAI verifier cannot be the Open Social membership signer");
const ledger=new ChainMemberLedger(deployment,rpc),prices=new MembershipPriceOracle({cacheFile:join(state,"pricing","price.json")});
const app=await createMemberServer({ledger,prices,signer,dbFile:join(state,"members.sqlite"),publicUrl:env.OSP_MEMBERS_PUBLIC_URL??"https://sponsor.opensocial.online/api/members",origins:(env.OSP_MEMBERS_ORIGINS??"https://opensocial.online,https://www.opensocial.online").split(",").map(v=>v.trim())});
await app.listen({host:env.OSP_MEMBERS_HOST??"127.0.0.1",port:Number(env.OSP_MEMBERS_PORT??8794)});
console.log(JSON.stringify({service:"open-social-memberships",signer:signer?.getAddress()??null,pricing:prices.status()}));
const close=async()=>{await app.close();process.exit(0);};process.once("SIGINT",close);process.once("SIGTERM",close);
