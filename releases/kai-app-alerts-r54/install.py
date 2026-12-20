#!/usr/bin/python3
SOURCES={'package.json': '{"name":"osp-alerts","version":"1.0.0","dependencies":{"web-push":"4.0.0"}}', 'package-lock.json': '{"name":"osp-alerts","version":"1.0.0","lockfileVersion":3,"requires":true,"packages":{"":{"name":"osp-alerts","version":"1.0.0","dependencies":{"web-push":"4.0.0"}},"node_modules/web-push":{"version":"4.0.0","resolved":"https://registry.npmjs.org/web-push/-/web-push-4.0.0.tgz","integrity":"sha512-iKzGK/q3k+kjoPK+fkbs8ymYvEqu5RJNAypEskW+UAYsC44upqb0f+T8QSYW4naowl9bzjlHRe8CI0NFCBzZeQ==","license":"MPL-2.0","dependencies":{"asn1.js":"^5.3.0","http_ece":"1.2.1","https-proxy-agent":"^9.1.0","jws":"^4.0.1"},"bin":{"web-push":"src/cli.js"},"engines":{"node":">= 16"}},"node_modules/asn1.js":{"version":"5.4.1","resolved":"https://registry.npmjs.org/asn1.js/-/asn1.js-5.4.1.tgz","integrity":"sha512-+I//4cYPccV8LdmBLiX8CYvf9Sp3vQsrqu2QNXRcrbiWvcx/UdlFiqUJJzxRQxgsZmvhXhn4cSKeSmoFjVdupA==","license":"MIT","dependencies":{"bn.js":"^4.0.0","inherits":"^2.0.1","minimalistic-assert":"^1.0.0","safer-buffer":"^2.1.0"}},"node_modules/bn.js":{"version":"4.12.5","resolved":"https://registry.npmjs.org/bn.js/-/bn.js-4.12.5.tgz","integrity":"sha512-3aRg6/JxfffFD+OlOjOFR3Vo79l39ooBTFucxx+MT3dhCtzn3EmiUPQo+6/OZuI2jbXi3YKgmiTFBgChQMwIRQ==","license":"MIT"},"node_modules/inherits":{"version":"2.0.4","resolved":"https://registry.npmjs.org/inherits/-/inherits-2.0.4.tgz","integrity":"sha512-k/vGaX4/Yla3WzyMCvTQOXYeIHvqOKtnqBduzTHpzpQZzAskKMhZ2K+EnBiSM9zGSoIFeMpXKxa4dYeZIQqewQ==","license":"ISC"},"node_modules/minimalistic-assert":{"version":"1.0.1","resolved":"https://registry.npmjs.org/minimalistic-assert/-/minimalistic-assert-1.0.1.tgz","integrity":"sha512-UtJcAD4yEaGtjPezWuO9wC4nwUnVH/8/Im3yEHQP4b67cXlD/Qr9hdITCU1xDbSEXg2XKNaP8jsReV7vQd00/A==","license":"ISC"},"node_modules/safer-buffer":{"version":"2.1.2","resolved":"https://registry.npmjs.org/safer-buffer/-/safer-buffer-2.1.2.tgz","integrity":"sha512-YZo3K82SD7Riyi0E1EQPojLz7kpepnSQI9IyPbHHg1XXXevb5dJI7tpyN2ADxGcQbHG7vcyRHk0cbwqcQriUtg==","license":"MIT"},"node_modules/http_ece":{"version":"1.2.1","resolved":"https://registry.npmjs.org/http_ece/-/http_ece-1.2.1.tgz","integrity":"sha512-+tzLoMYgXvicu60sVFoswTiu6BiQ6EX3DORRJQ3W2dNpNWCyZ3tcmRFZZ3jgVyw8ziWUCeUARKCkYDY6JgFx+w==","license":"MIT","engines":{"node":">=16"}},"node_modules/web-push/node_modules/https-proxy-agent":{"version":"9.1.0","resolved":"https://registry.npmjs.org/https-proxy-agent/-/https-proxy-agent-9.1.0.tgz","integrity":"sha512-ag87y7cJJ9/3+GxFr8Oy4O5faDsGRGnBGsJj/YjOSsSx/5eadKLYTMPlzuR6obgoCDDm0abAAZitXXQkMOPSpA==","license":"MIT","dependencies":{"agent-base":"9.0.0","debug":"^4.3.4","proxy-agent-negotiate":"1.1.0"},"engines":{"node":">= 20"}},"node_modules/web-push/node_modules/agent-base":{"version":"9.0.0","resolved":"https://registry.npmjs.org/agent-base/-/agent-base-9.0.0.tgz","integrity":"sha512-TQf59BsZnytt8GdJKLPfUZ54g/iaUL2OWDSFCCvMOhsHduDQxO8xC4PNeyIkVcA5KwL2phPSv0douC0fgWzmnA==","license":"MIT","engines":{"node":">= 20"}},"node_modules/debug":{"version":"4.4.3","resolved":"https://registry.npmjs.org/debug/-/debug-4.4.3.tgz","integrity":"sha512-RGwwWnwQvkVfavKVt22FGLw+xYSdzARwm0ru6DhTVA3umU5hZc28V3kO4stgYryrTlLpuvgI9GiijltAjNbcqA==","license":"MIT","dependencies":{"ms":"^2.1.3"},"engines":{"node":">=6.0"},"peerDependenciesMeta":{"supports-color":{"optional":true}}},"node_modules/ms":{"version":"2.1.3","resolved":"https://registry.npmjs.org/ms/-/ms-2.1.3.tgz","integrity":"sha512-6FlzubTLZG3J2a/NVCAleEhjzq5oxgHyaCU9yYXvcLsvoVaHJq/s5xXI6/XXP6tz7R9xAOtHnSO/tXtF3WRTlA==","license":"MIT"},"node_modules/proxy-agent-negotiate":{"version":"1.1.0","resolved":"https://registry.npmjs.org/proxy-agent-negotiate/-/proxy-agent-negotiate-1.1.0.tgz","integrity":"sha512-N8IBcM3UgCVzz2L2Lqv8DVntDnnC8/hiV4nEDUPkqq72TPUgYWjQc+bdZlBPZK9LzPAvOY//gAt0S0DApoOXWQ==","license":"MIT","engines":{"node":">= 20"},"peerDependencies":{"kerberos":"^2.0.0"},"peerDependenciesMeta":{"kerberos":{"optional":true}}},"node_modules/jws":{"version":"4.0.1","resolved":"https://registry.npmjs.org/jws/-/jws-4.0.1.tgz","integrity":"sha512-EKI/M/yqPncGUUh44xz0PxSidXFr/+r0pA70+gIYhjv+et7yxM+s29Y+VGDkovRofQem0fs7Uvf4+YmAdyRduA==","license":"MIT","dependencies":{"jwa":"^2.0.1","safe-buffer":"^5.0.1"}},"node_modules/jwa":{"version":"2.0.1","resolved":"https://registry.npmjs.org/jwa/-/jwa-2.0.1.tgz","integrity":"sha512-hRF04fqJIP8Abbkq5NKGN0Bbr3JxlQ+qhZufXVr0DvujKy93ZCbXZMHDL4EOtodSbCWxOqR8MS1tXA5hwqCXDg==","license":"MIT","dependencies":{"buffer-equal-constant-time":"^1.0.1","ecdsa-sig-formatter":"1.0.11","safe-buffer":"^5.0.1"}},"node_modules/buffer-equal-constant-time":{"version":"1.0.1","resolved":"https://registry.npmjs.org/buffer-equal-constant-time/-/buffer-equal-constant-time-1.0.1.tgz","integrity":"sha512-zRpUiDwd/xk6ADqPMATG8vc9VPrkck7T07OIx0gnjmJAnHnTVXNQG3vfvWNuiZIkwu9KrKdA1iJKfsfTVxE6NA==","license":"BSD-3-Clause"},"node_modules/ecdsa-sig-formatter":{"version":"1.0.11","resolved":"https://registry.npmjs.org/ecdsa-sig-formatter/-/ecdsa-sig-formatter-1.0.11.tgz","integrity":"sha512-nagl3RYrbNv6kQkeJIpt6NJZy8twLB/2vtz6yN9Z4vRKHN4/QZJIEbqohALSgwKdnksuY3k5Addp5lg8sVoVcQ==","license":"Apache-2.0","dependencies":{"safe-buffer":"^5.0.1"}},"node_modules/safe-buffer":{"version":"5.2.1","resolved":"https://registry.npmjs.org/safe-buffer/-/safe-buffer-5.2.1.tgz","integrity":"sha512-rp3So07KcdmmKbGvgaNxQSJr7bGVSVk5S9Eq1F+ppbRo70+YeaDxkw5Dd8NPN+GD6bjnYm2VuPuCXmpuYvmCXQ==","funding":[{"type":"github","url":"https://github.com/sponsors/feross"},{"type":"patreon","url":"https://www.patreon.com/feross"},{"type":"consulting","url":"https://feross.org/support"}],"license":"MIT"}}}', 'index.mjs': 'import {sendNotification,generateVAPIDKeys} from \'web-push\'\nimport {randomUUID} from \'node:crypto\'\nimport {utils} from \'koilib\'\nimport {check,hex} from \'../store.mjs\'\nconst day=86400000,now=()=>Date.now(),json=JSON.stringify\nconst clean=(s,n)=>String(s??\'\').replace(/[\\u0000-\\u001f\\u007f\\u202a-\\u202e\\u2066-\\u2069]/g,\' \').trim().slice(0,n)\nconst validToken=s=>typeof s===\'string\'&&/^[a-f0-9]{64}$/.test(s)\nfunction subscription(x){\n let u\n try{u=new URL(x.endpoint)}catch{}\n check(u?.protocol===\'https:\'&&!u.port&&!u.username&&!u.password&&u.href.length<2048&&\n [\'fcm.googleapis.com\',\'updates.push.services.mozilla.com\',\'web.push.apple.com\',\'wns2-bl2p.notify.windows.com\'].includes(u.hostname)&&u.pathname.length>5&&\n /^[\\w-]{87}$/.test(x.keys?.p256dh)&&/^[\\w-]{22}$/.test(x.keys?.auth),\'Unsupported browser push subscription\')\n return {endpoint:u.href,keys:{p256dh:x.keys.p256dh,auth:x.keys.auth}}\n}\nexport function alerts({app,api,st,session,project,view,caps,send=sendNotification,getData}){\n const {db,one,all,run,tx}=st\n db.exec(`\n CREATE TABLE IF NOT EXISTS a54keys(id INTEGER PRIMARY KEY,pair TEXT);\n CREATE TABLE IF NOT EXISTS a54prefs(a TEXT,p TEXT,enabled INTEGER,PRIMARY KEY(a,p));\n CREATE TABLE IF NOT EXISTS a54devices(id TEXT PRIMARY KEY,a TEXT,sub TEXT,expires INTEGER);\n CREATE INDEX IF NOT EXISTS a54dev ON a54devices(a);\n CREATE TABLE IF NOT EXISTS a54rules(id TEXT PRIMARY KEY,a TEXT,p TEXT,spec TEXT,due INTEGER,last TEXT);\n CREATE INDEX IF NOT EXISTS a54due ON a54rules(due);\n CREATE INDEX IF NOT EXISTS a54by ON a54rules(a,p);\n CREATE TABLE IF NOT EXISTS a54log(n INTEGER PRIMARY KEY AUTOINCREMENT,a TEXT,p TEXT,stamp INTEGER,body TEXT,tag TEXT);\n CREATE INDEX IF NOT EXISTS a54hist ON a54log(a,stamp);\n CREATE TABLE IF NOT EXISTS a54queue(id TEXT,n INTEGER,due INTEGER,tries INTEGER,PRIMARY KEY(id,n));\n CREATE INDEX IF NOT EXISTS a54retry ON a54queue(due);`)\n if(!one(\'SELECT id FROM a54keys\'))run(\'INSERT INTO a54keys VALUES(1,?)\',json(generateVAPIDKeys()))\n const keys=JSON.parse(one(\'SELECT pair FROM a54keys\').pair)\n function info(p,art=false){\n  const x=project(p)\n  if(!x?.active||x.blocked||!caps.launch)return\n  const r=view(x,false,x.liveRev)\n  return {project:p,title:clean(r.title,56),icon:art?r.iconDataUrl:undefined}\n }\n const enabled=(a,p)=>!!one(\'SELECT enabled FROM a54prefs WHERE a=? AND p=?\',a,p)?.enabled\n function publish(a,p,body,tag){\n  check(enabled(a,p)&&info(p),\'App alerts are disabled\',403)\n  const t=now()\n  if(tag&&one(\'SELECT n FROM a54log WHERE a=? AND p=? AND tag=? AND stamp>?\',a,p,tag,t-60000))return false\n  if(one(\'SELECT count(*) c FROM a54log WHERE a=? AND p=? AND stamp>?\',a,p,t-3600000).c>=6||\n   one(\'SELECT count(*) c FROM a54log WHERE a=? AND stamp>?\',a,t-day).c>=60||\n   one(\'SELECT n FROM a54log WHERE a=? AND p=? AND stamp>?\',a,p,t-30000))return false\n  const n=run(\'INSERT INTO a54log(a,p,stamp,body,tag) VALUES(?,?,?,?,?)\',a,p,t,body,tag).lastInsertRowid\n  run(\'INSERT INTO a54queue SELECT id,?,?,0 FROM a54devices WHERE a=? AND sub IS NOT NULL AND expires>?\',n,t,a,t)\n  return true\n }\n function prefs(a,p,on){\n  check(info(p)||!on,\'Unavailable project\')\n  run(\'INSERT OR REPLACE INTO a54prefs VALUES(?,?,?)\',a,p,+on)\n  if(!on){\n   run(\'DELETE FROM a54rules WHERE a=? AND p=?\',a,p)\n   run(\'DELETE FROM a54queue WHERE n IN (SELECT n FROM a54log WHERE a=? AND p=?)\',a,p)\n  }\n }\n function history(a,p,after=0,art=false){\n  return all(\'SELECT n,stamp,body,p FROM a54log WHERE a=? AND (? IS NULL OR p=?) AND n>? ORDER BY n DESC LIMIT ?\',a,p,p,after,art?6:40)\n   .flatMap(r=>{const x=info(r.p,art);return x&&(!art||enabled(a,r.p))?[{...x,n:r.n,stamp:r.stamp,body:r.body}]:[]})\n }\n app.post(\'/alerts/device\',api,q=>{\n  const a=q.user,b=q.body||{},sub=b.subscription?subscription(b.subscription):null\n  check(sub||validToken(b.token),\'Bad device\')\n  const id=hex(sub?sub.endpoint:b.token)\n  check(one(\'SELECT count(*) c FROM a54devices WHERE a=? AND id<>?\',a,id).c<12,\'Too many devices\')\n  run(\'DELETE FROM a54queue WHERE id=? AND NOT EXISTS(SELECT 1 FROM a54devices WHERE id=? AND a=?)\',id,id,a)\n  run(\'INSERT OR REPLACE INTO a54devices VALUES(?,?,?,?)\',id,a,sub?json(sub):null,now()+180*day)\n  return {ok:true,cursor:one(\'SELECT max(n) n FROM a54log WHERE a=?\',a).n||0}\n })\n app.post(\'/alerts/poll\',{bodyLimit:1024},q=>{\n  const {token,after,account}=q.body||{}\n  check(validToken(token)&&Number.isSafeInteger(after)&&after>=0&&typeof account===\'string\'&&one(\'SELECT id FROM a54devices WHERE a=? AND id=? AND sub IS NULL AND expires>?\',account,hex(token),now()),\'Unknown device\',403)\n  return {items:history(account,null,after,true)}\n })\n app.post(\'/alerts/center\',api,q=>{\n  const a=q.user,b=q.body||{}\n  if(typeof b.mute===\'string\'&&enabled(a,b.mute))prefs(a,b.mute,false)\n  if(b.cancel&&typeof b.cancel===\'string\')run(\'DELETE FROM a54rules WHERE id=? AND a=?\',b.cancel,a)\n  return {items:history(a,null),apps:all(\'SELECT p FROM a54prefs WHERE a=? AND enabled=1\',a).map(r=>info(r.p)).filter(Boolean),\n   rules:all(\'SELECT p,id,spec,due FROM a54rules WHERE a=? ORDER BY due LIMIT 100\',a).map(r=>({...r,spec:JSON.parse(r.spec)}))}\n })\n app.post(\'/sessions/:sid/alerts\',{...api,bodyLimit:4096},async q=>{\n  const s=await session(q),a=q.user,p=s.project,b=q.body||{},op=b.op\n  check(!s.preview,\'Publish and launch the app before enabling alerts.\')\n  if(op===\'status\')return {enabled:enabled(a,p),key:keys.publicKey}\n  if(op===\'allow\'||op===\'mute\'){prefs(a,p,op===\'allow\');return {enabled:enabled(a,p)}}\n  if(op===\'inbox\')return {items:history(a,p),rules:all(\'SELECT id,spec,due FROM a54rules WHERE a=? AND p=?\',a,p).map(r=>({...r,spec:JSON.parse(r.spec)}))}\n  check(enabled(a,p),\'Allow notifications for this app first.\',403)\n  if(op===\'cancel\'){run(\'DELETE FROM a54rules WHERE a=? AND p=? AND id=?\',a,p,String(b.id));return {ok:true}}\n  const body=clean(b.body,170),tag=clean(b.tag,48)\n  check(body,\'Provide a message\')\n  if(op===\'notify\'){check(tx(()=>publish(a,p,body,tag)),\'Notification limit reached\',429);return {ok:true}}\n  check([\'schedule\',\'watch\'].includes(op),\'Unsupported alert\')\n  const spec={body,tag,kind:op===\'schedule\'?\'time\':b.kind}\n  let due=now()\n  if(op===\'schedule\'){\n   due=b.at;check(Number.isSafeInteger(due)&&due>now()&&due<=now()+366*day,\'Use a future Unix time in milliseconds within one year\')\n   if(b.everyMs){check(Number.isSafeInteger(b.everyMs)&&b.everyMs>=3600000&&b.everyMs<=365*day,\'Repeat hourly or less often\');spec.everyMs=b.everyMs}\n  }else if(b.kind===\'producer\'){\n   check(typeof b.address===\'string\'&&/^[1-9A-HJ-NP-Za-km-z]{25,40}$/.test(b.address)&&utils.isChecksumAddress(b.address),\'Invalid producer\')\n   spec.address=b.address\n  }else if(b.kind===\'chain\'){\n   check(typeof b.task===\'string\'&&one(\'SELECT id FROM chain_tasks WHERE id=? AND scope=?\',b.task,json([a,p,0])),\'Create a chain watch first\')\n   spec.task=b.task\n  }else{\n   check([\'price\',\'weather\'].includes(b.kind)&&[\'above\',\'below\'].includes(b.direction)&&Number.isFinite(b.threshold),\'Invalid condition\')\n   Object.assign(spec,{direction:b.direction,threshold:b.threshold})\n   if(b.kind===\'price\'){check(typeof b.symbol===\'string\'&&/^[A-Z0-9]{1,15}$/.test(b.symbol),\'Invalid coin\');spec.symbol=b.symbol}\n   else{\n    check(Number.isFinite(b.lat)&&Math.abs(b.lat)<=90&&Number.isFinite(b.lon)&&Math.abs(b.lon)<=180&&[\'temperatureC\',\'windKmh\',\'humidityPct\'].includes(b.field),\'Invalid weather rule\')\n    Object.assign(spec,{lat:+b.lat.toFixed(2),lon:+b.lon.toFixed(2),field:b.field})\n   }\n  }\n  const id=hex(json([a,p,tag||(op===\'schedule\'?[spec,due]:spec)]))\n  check(one(\'SELECT count(*) c FROM a54rules WHERE a=? AND p=? AND id<>?\',a,p,id).c<12&&one(\'SELECT count(*) c FROM a54rules WHERE a=? AND id<>?\',a,id).c<60,\'Alert limit reached\')\n  run(\'INSERT INTO a54rules VALUES(?,?,?,?,?,NULL) ON CONFLICT(id) DO UPDATE SET spec=excluded.spec,due=excluded.due,last=NULL WHERE spec<>excluded.spec OR (excluded.spec LIKE ? AND due<>excluded.due)\',id,a,p,json(spec),due,\'%"kind":"time"%\')\n  return {id}\n })\n const data=getData|| (async path=>{\n  const r=await fetch(\'http://127.0.0.1:18797/api/experience-data/v1/\'+path,{redirect:\'error\',signal:AbortSignal.timeout(6000)})\n  if(!r.ok)throw Error()\n  const x=await r.json();if(x.stale)throw Error();return x\n })\n async function evaluate(r,read){\n  const {id,a,p}=r,b=JSON.parse(r.spec),t=now()\n  if(!enabled(a,p)||!info(p)){run(\'DELETE FROM a54rules WHERE id=?\',id);return}\n  let fire=true,last=\'\',body=b.body\n  if(b.kind!==\'time\'){\n   if(b.kind===\'producer\'){\n    const x=(await read(\'koinos/balance?address=\'+b.address)).production\n    if(!x||x.stale||!x.complete)return\n    last=String(x.latest?.height||0);fire=r.last!==null&&+last>+r.last\n    if(fire)body=clean(body+\' · #\'+last,210)\n   }else if(b.kind===\'chain\'){\n    const scope=json([a,p,0])\n    if(!one(\'SELECT id FROM chain_tasks WHERE scope=? AND id=? AND expires>?\',scope,b.task,t)){run(\'DELETE FROM a54rules WHERE id=?\',id);return}\n    last=String(one(\'SELECT max(stamp) n FROM chain_notices WHERE task=? AND scope=?\',b.task,scope).n||0)\n    fire=r.last!==null&&+last>+r.last\n   }else{\n    const v=b.kind===\'price\'?(await read(\'markets\')).coins.find(x=>x.symbol===b.symbol)?.price:(await read(\'weather?lat=\'+b.lat+\'&lon=\'+b.lon))[b.field]\n    if(v==null||!Number.isFinite(+v))return\n    last=String(b.direction===\'above\'?+v>b.threshold:+v<b.threshold)\n    fire=last===\'true\'&&r.last!==\'true\'\n   }\n  }\n  tx(()=>{\n   if(!one(\'SELECT id FROM a54rules WHERE id=? AND spec=?\',id,r.spec)||!enabled(a,p)||!info(p))return\n   if(fire&&!publish(a,p,body,b.tag)){run(\'UPDATE a54rules SET due=? WHERE id=?\',t+60000,id);return}\n   if(b.kind===\'time\'&&!b.everyMs)run(\'DELETE FROM a54rules WHERE id=?\',id)\n   else run(\'UPDATE a54rules SET due=?,last=? WHERE id=?\',b.everyMs?r.due+(Math.floor((t-r.due)/b.everyMs)+1)*b.everyMs:t+({weather:600000,price:120000,producer:60000,chain:60000}[b.kind]),last,id)\n  })\n }\n async function deliver(r){\n  const x=info(r.p),done=()=>run(\'DELETE FROM a54queue WHERE id=? AND n=?\',r.id,r.n)\n  if(!x||!enabled(r.a,r.p)||r.tries>=6||now()-r.stamp>day)return done()\n  try{\n   await send(JSON.parse(r.sub),json({account:r.a,project:r.p,title:x.title,body:r.body,n:r.n}),{TTL:3600,timeout:8000,vapidDetails:{...keys,subject:\'https://opensocial.online\'}})\n   done()\n  }catch(e){\n   if([404,410].includes(e.statusCode)){run(\'DELETE FROM a54devices WHERE id=? AND sub=?\',r.id,r.sub);done()}\n   else run(\'UPDATE a54queue SET tries=tries+1,due=? WHERE id=? AND n=?\',now()+30000*2**r.tries,r.id,r.n)\n  }\n }\n let busy=false,cleanup=0\n async function tick(){\n  if(busy||!caps.launch)return\n  busy=true\n  try{\n   const t=now(),cache=new Map()\n   if(cleanup<t){\n    run(\'DELETE FROM a54devices WHERE expires<?\',t)\n    run(\'DELETE FROM a54log WHERE stamp<?\',t-30*day)\n    run(\'DELETE FROM a54queue WHERE due<? OR id NOT IN (SELECT id FROM a54devices)\',t-day)\n    cleanup=t+3600000\n   }\n   const read=path=>{if(!cache.has(path))cache.set(path,data(path));return cache.get(path)}\n   const jobs=all(\'SELECT * FROM a54rules WHERE due<=? ORDER BY due LIMIT 24\',t)\n   for(const r of jobs)run(\'UPDATE a54rules SET due=? WHERE id=?\',t+60000,r.id)\n   const queue=all(\'SELECT q.*,d.sub,l.a,l.p,l.stamp,l.body FROM a54queue q JOIN a54devices d ON d.id=q.id JOIN a54log l ON l.n=q.n AND d.a=l.a WHERE q.due<=? ORDER BY q.due LIMIT 12\',t)\n   await Promise.all([...jobs.map(r=>evaluate(r,read).catch(()=>{})),...queue.map(deliver)])\n  }finally{busy=false}\n }\n const timer=setInterval(()=>tick().catch(()=>console.warn(\'KAI alerts update deferred\')),5000);timer.unref()\n app.addHook(\'onClose\',async()=>clearInterval(timer))\n return tick\n}\n', 'test.mjs': "import assert from 'node:assert/strict'\nimport {DatabaseSync} from 'node:sqlite'\nimport {alerts} from './index.mjs'\nimport {generateVAPIDKeys,generateRequestDetails} from 'web-push'\nimport {randomBytes} from 'node:crypto'\nconst db=new DatabaseSync(':memory:'),st={db,one:(s,...v)=>db.prepare(s).get(...v),run:(s,...v)=>db.prepare(s).run(...v),all:(s,...v)=>db.prepare(s).all(...v),tx:f=>f()}\nlet routes={},tick,stop,web=[],latest=50,price=5,preview=0\nconst app={post:(k,opt,f)=>routes[k]=f,addHook:(k,f)=>stop=f}\nconst mount=()=>tick=alerts({app,st,api:{},caps:{launch:true},session:async()=>({project:'p',preview}),project:()=>({active:true}),view:()=>({title:'App'}),send:async(s,j,o)=>{assert(generateRequestDetails(s,j,o).body);web.push(JSON.parse(j))},getData:async()=>({production:{complete:true,latest:{height:latest}},coins:[{symbol:'ABC',price}],temperatureC:40})})\nmount()\nconst call=async(op,body={},user='a')=>routes['/sessions/:sid/alerts']({user,body:{op,...body}})\nconst token='7'.repeat(64),sub={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{p256dh:generateVAPIDKeys().publicKey,auth:randomBytes(16).toString('base64url')}}\nconst device=async body=>routes['/alerts/device']({user:'a',body})\nconst poll=async(account='a')=>routes['/alerts/poll']({body:{token,account,after:0}})\nawait assert.rejects(call('notify',{body:'denied'}))\npreview=1;await assert.rejects(call('allow'));preview=0\nawait device({token});await device({subscription:sub})\nawait assert.rejects(device({subscription:{...sub,endpoint:'http://localhost/invalid'}}))\nconst {key}=await call('status')\nawait call('allow')\nawait call('notify',{body:'Hello'})\nawait assert.rejects(call('notify',{body:'Spam'}))\nawait assert.rejects(poll('b'))\nawait tick()\nassert.equal(web[0].body,'Hello')\nassert.equal((await poll()).items.length,1)\nassert.equal((await call('inbox',{},'b')).items.length,0)\nconst old=Date.now;let t=old();Date.now=()=>t\nawait call('schedule',{body:'Later',at:t+50000})\nawait stop();mount()\nassert.equal((await call('status')).key,key)\nt+=60000;await tick()\nassert.equal((await poll()).items[0].body,'Later')\nconst watch=(kind,args)=>call('watch',{...args,body:kind,kind})\nawait watch('producer',{address:'1MbsVfNw6yzQqA8499d8KQj8qdLyRs8CzW'})\nawait tick();latest++\nt+=65000;await tick()\nassert.equal((await poll()).items[0].body,'producer · #51')\nawait watch('price',{symbol:'ABC',threshold:10,direction:'above'})\nawait tick();price=11;t+=125000;await tick()\nassert.equal((await poll()).items[0].body,'price')\nt+=130000;await tick()\nassert.equal((await poll()).items.length,4)\nawait watch('weather',{field:'temperatureC',lat:1,lon:2,threshold:30,direction:'above'})\nawait tick();assert.equal((await poll()).items[0].body,'weather')\nawait call('mute')\nassert.equal((await poll()).items.length,0)\nassert.equal((await call('inbox')).rules.length,0)\nawait stop();Date.now=old;db.close()\nconsole.log('KAI alert tests passed')\n", 'prompt': '\nfunction withAlerts(input,billing){\n if(billing!==\'pilot\'||!/(?:notif(?:y|ies|ications?)|remind(?:er)?|alerts?|push message|alarm|block produced|monitor.*background)/i.test(input.prompt))return input\n const extra=`\nOpen Social published app notification SDK. Only for requested alerts. Do not use browser Notification or timers for background delivery. Feature detect window.OpenSocial?.notifications as N. Show a clear Enable button and on its click await N.requestPermission({reason:"..."}) -> {enabled}. Never repeatedly prompt. In preview explain published app required. All methods asynchronous, handle errors. After opt-in use N.notify({body,tag}) for an immediate event, N.schedule({body,at,tag,everyMs}) for a future epoch millisecond time (everyMs optional, >=3600000), or N.watch({body,tag,kind:"producer",address}) for new finalized blocks; kind:"price" uses symbol uppercase, direction:"above" or "below", threshold USD (top 100); kind:"weather" uses lat,lon,field:"temperatureC"|"windKmh"|"humidityPct",direction,threshold; kind:"chain" uses task from an approved OpenSocial.chain.watch result.id. Supply unique stable tags. Schedule and watch return {id}. Use N.inbox() -> {items,rules}, N.cancel({id}), N.status() -> {enabled}. Only current user\'s own alerts. Max 6 per app per hour, 30s apart. Delivery can be delayed. Existing app player bell manages alerts. No direct tokens or recipient selection.`\n return input.prompt.length+extra.length<=100000?{...input,prompt:input.prompt+extra}:input\n}\n'}
def patch54(stage,sources):
    module=stage/'os'
    def change(path,old,new):
        need(path.resolve()==path and path.is_file(),'Expected '+path.name)
        data=path.read_text()
        need(data.count(old)==1,'Unrecognized '+path.name+' near '+old[:40])
        path.write_text(data.replace(old,new))
    change(module/'app.mjs',"    ok: one('SELECT 1 n').n === 1,","    ok: one('SELECT 1 n').n === 1,\n    appNotifications: 54,")
    change(module/'play.mjs','  tools({app,api,st,session,env})','  tools({app,api,st,session,env})\n  alerts54({app,api,st,session,project,view,caps})')
    change(module/'play.mjs','export function registerPlayer(', "import {alerts as alerts54} from './alerts54/index.mjs'\nexport function registerPlayer(")
    player=stage/'player/host/player.html'
    change(player,'      viewer: () => send("viewer"),','      notifications: Object.freeze({'+','.join(op+':(v={})=>send("data","notifications",{...v,op:"'+op+'"})' for op in ['status','requestPermission','notify','watch','schedule','cancel','inbox'])+'}),\n      viewer: () => send("viewer"),')
    change(player,'key === "chain" ? 130000','(key === "chain" || key === "notifications") ? 130000')
    code=module/'builds.mjs'
    target='...icons.input(projectId,base,billing,payload),' if '...icons.input(projectId,base,billing,payload),' in code.read_text() else '...JSON.parse(payload),'
    change(code,target,'...withAlerts('+target[3:-1]+',billing),')
    with code.open('a') as f:f.write(sources['prompt'])
    dest=module/'alerts54'
    dest.mkdir(mode=0o755)
    dest.chmod(0o755)
    for name in ('package.json','package-lock.json','index.mjs','test.mjs'):
        file=dest/name
        file.write_text(sources[name])
        file.chmod(0o644)
    return dest
def dependencies(dest):
    import tarfile,io,urllib.request,base64,time
    specs=json.loads((dest/'package-lock.json').read_text())['packages']
    for folder,meta in specs.items():
        if not folder:continue
        url=meta['resolved']
        need(url.startswith('https://registry.npmjs.org/'),'Unexpected registry')
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url,timeout=20) as reply:data=reply.read(12000000)
                need(meta['integrity']=='sha512-'+base64.b64encode(hashlib.sha512(data).digest()).decode(),'Dependency checksum mismatch')
                break
            except Exception:
                if attempt==2:raise
                time.sleep(1)
        with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as tar:
            for entry in tar:
                path=Path(entry.name)
                need(not path.is_absolute() and path.parts[0]=='package' and '..' not in path.parts,'Unsafe dependency path')
                if entry.isdir():continue
                need(entry.isfile() and entry.size<=12000000,'Unexpected dependency file')
                target=(dest/folder).joinpath(*path.parts[1:])
                target.parent.mkdir(parents=True,exist_ok=True)
                need(not target.exists() and target.resolve()==target,'Duplicate dependency path')
                target.write_bytes(tar.extractfile(entry).read())
                target.chmod(0o644)
    for p in dest.rglob('*'):
        if p.is_dir():p.chmod(0o755)
"""Self-contained installer body. package.py prepends the patch and source payload."""
import fcntl, hashlib, json, os, shutil, signal, subprocess, sys, tempfile, time, uuid
from pathlib import Path

SERVICE='osp-experiences'
PREFIX=Path('/opt')/SERVICE
RELEASES=PREFIX/'releases'
ACTIVE=PREFIX/'current'
DB=Path('/var/lib')/SERVICE/'experiences.sqlite'
STAMP='.kai-alerts-r54.json'
NAMES=['app.mjs','builds.mjs','play.mjs','alerts54/index.mjs','../player/host/player.html']
LOCKS=[]

def need(condition, message):
    if not condition:
        raise RuntimeError(message)

def command(*argv, seconds=45, cwd='/'):
    r=subprocess.run(argv, text=True, capture_output=True, check=False, timeout=seconds, cwd=cwd)
    if r.returncode:
        raise RuntimeError(str(argv[0])+' failed. '+(r.stderr or r.stdout).strip()[-420:])
    return r.stdout.strip()

def check_path(p):
    need(p.resolve(strict=True)==p and not p.stat().st_mode & 0o022 and p.stat().st_uid==0,
         'Expected root-owned install path '+str(p))

def check_release(p):
    need(p.parent==RELEASES and p.is_dir(),'Unexpected Experiences release path.')
    for target in [p,p/'os',p/'os'/'node_modules',p/'os'/'main.mjs',*(p/'os'/s for s in NAMES[:3])]:
        check_path(target)

def runtime(active):
    need(command('systemctl','show','-p','User','--value',SERVICE)==SERVICE,
         'Unexpected service account.')
    need(command('systemctl','show','-p','WorkingDirectory','--value',SERVICE)==str(ACTIVE/'os'),
         'Expected the installed Open Social Experiences layout.')
    pid=command('systemctl','show','-p','MainPID','--value',SERVICE)
    node=Path('/proc',pid,'exe').resolve() if pid.isdigit() and int(pid)>0 else Path(shutil.which('node') or '/missing')
    need(node.is_file() and node.name in ['node','nodejs'],'Cannot identify service Node runtime.')
    check_path(node)
    return node

def run_service(node,*args,cwd='/'):
    return command('runuser','-u',SERVICE,'--','env','-i','PATH=/usr/local/bin:/usr/bin:/bin','HOME=/tmp',
                   str(node),'--experimental-sqlite',*args,cwd=cwd,seconds=75)

def idle(node):
    need(DB.is_file() and DB.resolve()==DB,'Expected installed Experiences database at '+str(DB))
    busy=run_service(node,'-e',"""
const db = new (require('node:sqlite').DatabaseSync)(process.argv[1],{readOnly:true})
console.log(db.prepare("SELECT count(*) AS n FROM jobs WHERE state IN ('queued','running')").get().n)
db.close()
""",str(DB))
    need(busy=='0','KAI is building or saving a project. Wait for the build to finish and rerun this same command.')

def healthy(icons, timeout=45):
    end=time.monotonic()+timeout
    while True:
        try:
            data=json.loads(command('curl','-q','--noproxy','*','-fsS','--max-time','4','--max-filesize','32768',
                                    'http://127.0.0.1:8795/healthz',seconds=6))
            if (data.get('ok') is True and data.get('version')=='0.18.1' and data.get('workerConnected') is True
                and data.get('build') is True and data.get('fundedBy')=='operator'
                and ((data.get('appNotifications')==54 and data.get('launch') is True)==icons)):
                return
        except (RuntimeError,ValueError,OSError,subprocess.TimeoutExpired):
            pass
        if time.monotonic()>=end:
            raise RuntimeError('Could not verify the local Experiences service and connected KAI worker.')
        time.sleep(1.5)

def fingerprint(release):
    return {f:hashlib.sha256((release/'os'/f).read_bytes()).hexdigest() for f in NAMES}

def switch(expected,target):
    need(ACTIVE.is_symlink() and ACTIVE.resolve(strict=True)==expected,'Active release changed during install.')
    next_link=PREFIX/('app-alerts-r54-'+uuid.uuid4().hex)
    os.symlink(target,next_link)
    os.replace(next_link,ACTIVE)

def interrupted(*_):
    raise RuntimeError('Update interrupted.')

def activate(node,old,new,rollback):
    idle(node)
    signals=(signal.SIGINT,signal.SIGTERM,signal.SIGHUP)
    for s in signals: signal.signal(s,interrupted)
    print('Switching only the Experiences service. Previous code retained at '+str(old),flush=True)
    try:
        command('systemctl','stop',SERVICE,seconds=150)
        idle(node)
        switch(old,new)
        command('systemctl','start',SERVICE)
        healthy(not rollback)
    except BaseException:
        for s in signals: signal.signal(s,signal.SIG_IGN)
        print('Checking the previous release and service.',flush=True)
        try:
            if ACTIVE.resolve()==new:
                # Worker input changes between releases. Never interrupt a newly claimed job.
                idle(node)
                command('systemctl','stop',SERVICE,seconds=150)
                idle(node)
                switch(new,old)
            need(ACTIVE.resolve()==old,'Another deployment changed the current release.')
            command('systemctl','start',SERVICE)
            healthy(rollback)
            print('Previous service verified.',flush=True)
        except BaseException:
            if ACTIVE.resolve() in (old,new):
                try: command('systemctl','start',SERVICE)
                except Exception: pass
            print('Could not verify automatic rollback. Check osp-experiences and preserve both releases.',file=sys.stderr)
            raise
        raise
    finally:
        for s in signals: signal.signal(s,signal.SIG_DFL)

def main(sources):
    need(os.geteuid()==0,'Run with sudo python3 -I on the Open Social VPS.')
    need(sys.argv[1:] in ([],['status'],['rollback']),'Usage: sudo python3 -I /opt/osp-experiences/current/alerts54-install.py [status|rollback]')
    for name in ('osp-mainnet-update.lock','osp-experiences.install'):
        lock=open('/run/lock/'+name,'a')
        LOCKS.append(lock)
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    for p in (PREFIX,RELEASES):check_path(p)
    need(ACTIVE.is_symlink(),'Missing Open Social Experiences service link.')
    old=ACTIVE.resolve(strict=True)
    check_release(old)
    node=runtime(old)
    stamp=old/STAMP
    installed=stamp.is_file()
    if installed:
        check_path(stamp)
        previous=json.loads(stamp.read_text())
        need(previous['sha256']==fingerprint(old),'Custom changes found. Current files preserved.')
    if sys.argv[1:]==['rollback']:
        need(installed,'No active r54 notification release to roll back.')
        prior=Path(previous['previous'])
        check_release(prior)
        need(prior!=old and not (prior/STAMP).exists(),'No prior unmodified release.')
        activate(node,old,prior,True)
        print('Restored the previous Experiences release. Project revisions and art have been retained.')
        return
    healthy(installed,10)
    if installed:
        print('Open Social app alerts r54 already active. KAI worker connected.')
        return
    if sys.argv[1:]==['status']:
        print('Existing Experiences service healthy. App alerts r54 are not active.')
        return
    idle(node)
    stage=Path(tempfile.mkdtemp(prefix='app-alerts-r54-',dir=RELEASES))
    print('Staging r54 and checking alerts on temporary local data.',flush=True)
    try:
        command('cp','-a','--reflink=auto',str(old)+'/.',str(stage),seconds=120)
        stage.chmod(0o755)
        check_release(stage)
        module=stage/'os'
        dest=patch54(stage,sources)
        print("Checking pinned Web Push dependencies.",flush=True)
        dependencies(dest)
        for item in NAMES[:-1]:run_service(node,'--check',str(module/item),cwd=module)
        run_service(node,'--input-type=module','-e',"await import('./app.mjs')",cwd=module)
        print(run_service(node,'test.mjs',cwd=dest),flush=True)
        (dest/'test.mjs').unlink()
        shutil.copyfile(__file__,stage/'alerts54-install.py')
        (stage/STAMP).write_text(json.dumps({'previous':str(old),'sha256':fingerprint(stage)}))
    except BaseException:
        if ACTIVE.resolve()==old:
            shutil.rmtree(stage,ignore_errors=True)
        raise
    print('Local checks passed. Existing projects, service settings and keys stay in place.',flush=True)
    activate(node,old,stage,False)
    print('Open Social app alerts r54 active. KAI worker connected.')
    print('Rollback command is sudo python3 -I /opt/osp-experiences/current/alerts54-install.py rollback')

if __name__=='__main__':
    try: main(SOURCES)
    except KeyboardInterrupt: sys.exit('Cancelled.')
    except Exception as e: sys.exit('Stopped. '+str(e))
