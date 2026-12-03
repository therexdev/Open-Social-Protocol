import {Signer} from "koilib";
import {randomBytes} from "node:crypto";
import {existsSync,writeFileSync,readFileSync,chmodSync} from "node:fs";
const file=process.argv[2];if(!file)throw Error("Usage: node ops/chat/create-payer.mjs /etc/osp-chat/payer.wif");
if(!existsSync(file))writeFileSync(file,new Signer({privateKey:randomBytes(32).toString("hex")}).getPrivateKey("wif")+"\n",{mode:0o600,flag:"wx",flush:true});
chmodSync(file,0o600);console.log(`Chat payer public address: ${Signer.fromWif(readFileSync(file,"utf8").trim()).getAddress()}`);
