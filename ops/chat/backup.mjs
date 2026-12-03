import {DatabaseSync,backup} from "node:sqlite";
import {mkdirSync,chmodSync} from "node:fs";
import {resolve} from "node:path";
const [source="/var/lib/osp-chat/chat.sqlite",destination]=process.argv.slice(2);
if(!destination)throw Error("Usage: node --experimental-sqlite ops/chat/backup.mjs /var/lib/osp-chat/chat.sqlite /path/to/chat-backup.sqlite");
const db=new DatabaseSync(source,{readOnly:true});try{await backup(db,resolve(destination));chmodSync(destination,0o600);}finally{db.close();}
console.log("Consistent database backup complete. Back up /var/lib/osp-chat/files too when using disk attachment storage.");
