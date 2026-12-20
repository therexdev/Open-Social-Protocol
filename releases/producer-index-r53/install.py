#!/usr/bin/python3
"""Open Social r53. Run with sudo python3 -I install.py [rollback]."""
import fcntl,hashlib,json,os,re,shutil,subprocess,sys,tempfile,time,urllib.request
from pathlib import Path
os.environ.clear()
os.environ['PATH']='/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
os.umask(0o077)
svc='osp-experience-data'
root=Path('/opt')/svc
unit=Path('/etc/systemd/system')/(svc+'.service')
backup=Path('/var/backups/osp-index-r53')
db='/var/lib/osp-index-r53/mainnet.sqlite'
def need(cond,msg):
 if not cond:raise RuntimeError(msg)
def cmd(*args):
 return subprocess.check_output(args,text=True,timeout=90).strip()
def prop(k):return cmd('systemctl','show',svc,'-p',k,'--value')
def write(p,s,mode=0o644):
 fd,tmp=tempfile.mkstemp(dir=p.parent)
 with os.fdopen(fd,'w') as f:
  f.write(s);f.flush();os.fsync(f.fileno())
 os.chmod(tmp,mode)
 os.replace(tmp,p)
def health():
 with urllib.request.urlopen('http://127.0.0.1:18797/api/experience-data/v1/health',timeout=2) as r:
  h=json.load(r)
  return h.get('ok') and 'koinos/balance' in h['routes']
def verify(directory,persistent):
 for i in range(30):
  try:
   pid=prop('MainPID')
   proc=Path('/proc')/pid
   if pid!='0' and (proc/'cwd').resolve()==directory and health():
    if not persistent or any(os.readlink(fd).endswith('/osp-index-r53/mainnet.sqlite') for fd in (proc/'fd').iterdir()):
     time.sleep(2)
     if pid==prop('MainPID') and health():return
  except Exception:pass
  time.sleep(1)
 raise RuntimeError('Gateway readiness failed. Check journalctl -u '+svc)
def activate(content,directory,persistent):
 write(unit,content)
 cmd('systemctl','daemon-reload')
 cmd('systemctl','restart',svc)
 verify(directory,persistent)
def main():
 need(os.geteuid()==0,'Use sudo')
 lock=open('/run/osp-producers-r32.lock','w')
 fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
 need(sys.argv[1:] in ([],['rollback']),'Expected no argument or rollback')
 rollback=len(sys.argv)>1
 need(unit.resolve()==unit and prop('FragmentPath')==str(unit) and prop('DynamicUser')=='yes','Expected standard data gateway unit')
 old=Path(prop('WorkingDirectory'))
 need(old.parent==root and old.resolve()==old and old.is_dir(),'Unexpected gateway directory')
 before=unit.read_text()
 previous=backup/'previous.service'
 active=backup/'active.service'
 if 'OSP_PRODUCER_DB=' in before:
  need(active.read_text()==before and (old/'producers.mjs').read_text()==source,'Gateway changed since r53. Preserving changes.')
  if rollback:
   prior=previous.read_text()
   prior_dir=Path(re.search(r'^WorkingDirectory=(.+)$',prior,re.M)[1])
   need(prior_dir.is_dir() and prior_dir.parent==root,'Prior release missing')
   activate(prior,prior_dir,False)
   print('Previous gateway restored. SQLite retained.')
   return
  verify(old,True)
  print('r53 already active. SQLite open.')
  return
 need(not rollback,'r53 is not active')
 need(health(),'Gateway unhealthy before update')
 need(before.count('WorkingDirectory='+str(old)+'\n')==1 and 'StateDirectory=' not in before,'Customized service preserved')
 m=re.search(r'^ExecStart=(/[^ ]+) server.mjs$',before,re.M)
 need(m and 'extend(handlers,fetchJson,clock)' in (old/'server.mjs').read_text(),'Expected r32 gateway')
 node=m[1]
 need(hashlib.sha256((old/'producers.mjs').read_bytes()).hexdigest()=='deb808a1f49b411ad2587f32a4ffd42a58b24e577ecf52f3be0818da71db599b','Unexpected producer revision. No change.')
 need(not any(p.is_symlink() for p in old.rglob('*')),'Unexpected symlink in gateway')
 stage=Path(tempfile.mkdtemp(prefix='index-r53-',dir=root))
 try:
  shutil.copytree(old,stage,dirs_exist_ok=True)
  stage.chmod(0o755)
  write(stage/'producers.mjs',source)
  write(stage/'test53.mjs',test)
  print(cmd('runuser','-u','nobody','--',node,stage/'test53.mjs'),flush=True)
  (stage/'test53.mjs').unlink()
  after=before.replace('WorkingDirectory='+str(old)+'\n',f'WorkingDirectory={stage}\nStateDirectory=osp-index-r53\nStateDirectoryMode=0700\nEnvironment=OSP_PRODUCER_DB={db}\n')
  backup.mkdir(mode=0o700,parents=True,exist_ok=True)
  need(backup.resolve()==backup and backup.stat().st_uid==0 and not backup.stat().st_mode&0o022,'Unexpected backup permissions')
  write(previous,before,0o600)
  write(active,after,0o600)
  write(backup/'install.py',Path(__file__).read_text(),0o600)
  need(unit.read_text()==before,'Service changed during preflight')
 except BaseException:
  shutil.rmtree(stage,ignore_errors=True)
  raise
 try:activate(after,stage,True)
 except BaseException:
  print('Activation failed. Restoring previous service.',flush=True)
  activate(before,old,False)
  raise
 print('OPEN SOCIAL r53 ACTIVE - gateway healthy and SQLite open.')
 print('Rollback: sudo python3 -I /var/backups/osp-index-r53/install.py rollback')
 print('Checking producer activity...')
 for _ in range(15):
  log=cmd('journalctl','-u',svc,'_PID='+prop('MainPID'),'-n','40','--no-pager','-o','cat')
  lines=[s for s in log.splitlines() if s.startswith('Producer index advancing through')]
  if lines:
   print(lines[-1]);return
  time.sleep(2)
 print('No confirmed RPC batch yet. Inspect sudo journalctl -u osp-experience-data -n 30 --no-pager')
# Embedded gateway and offline test
source=r'''// R30. One bounded index per gateway. No viewer-specific index or arbitrary RPC interface.
import {decodeAddress,balanceAtoms} from './providers/koinos.mjs'
import {createCache,fail} from './core.mjs'
const chain='EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA=='
const vhp='12Y5vW6gk8GceH53YfRkRre2Rrcsgw7Naq',pob='159myq5YUhhoVWu3wsHKHiJYKPKGUrGiyv'
const nodes=['https://api.koinosai.com','https://api.koinos.io','https://api.koinosblocks.com']
const day=86400000,validId=x=>/^0x1220[0-9a-f]{64}$/.test(x)
function check(x){if(!x)throw fail(502,'invalid_provider_response')}
function uint(x){check(/^\d+$/.test(String(x))&&Number.isSafeInteger(+x));return +x}
function field(buf,key){
 let pos=0
 function num(){let n=0n;for(let i=0n;i<70n;i+=7n){check(pos<buf.length);const b=buf[pos++];n|=BigInt(b&127)<<i;if(b<128)return n}throw Error()}
 while(pos<buf.length){
  const tag=Number(num());check(tag>=8)
  const type=tag&7;let value
  if(type===0)value=num()
  else{
   check(type===2||type===1||type===5)
   const size=type===2?Number(num()):type===1?8:4
   check(size<=buf.length-pos);value=buf.subarray(pos,pos+size);pos+=size
  }
  if((tag>>>3)===key)return value
 }
 throw Error()
}
export function consensus(meta,params){
 const read=x=>field(Buffer.from(x,'base64url'),1)
 const difficulty=field(read(meta),2),q=Number(field(read(params),4))
 check(difficulty.length===16&&q>0&&q<=60000)
 const d=BigInt('0x'+difficulty.toString('hex'));check(d>0n)
 return {difficulty:String(d),quantumMs:q}
}
export function rate(d,q,v){
 const S=1n<<128n,w=((S-1n)/BigInt(d))*BigInt(v)
 return w>0n?Number(S)*q/Number(w>S?S:w):null
}
export function decodeBatch(data,start,count,now){
 const rows=data.block_items
 check(Array.isArray(rows)&&rows.length===count)
 const arr=rows.map(item=>{
  const b=item.block,h=b.header,t=uint(h.timestamp),n=uint(h.height)
  check(b.id===item.block_id&&validId(b.id)&&validId(h.previous)&&decodeAddress(h.signer)&&t>1e12&&t<=now+60000)
  return {height:n,time:t,signer:h.signer,id:b.id,previous:h.previous}
 }).sort((a,b)=>a.height-b.height)
 for(let i=0;i<count;i++)check(arr[i].height===start+i&&(!i||joins(arr[i-1],arr[i])))
 return arr
}
function joins(a,b){return a.height+1===b.height&&a.id===b.previous&&a.time<=b.time}
export function stats(rows,address,now,synced){
 const first=rows[0],last=rows.at(-1),cut=now-day
 const fresh=!!last&&now-synced<180000&&now>=synced&&now-last.time<900000
 const complete=fresh&&first.time<=cut
 const hours=Array(24).fill(0),recent=[]
 let total=0
 for(let i=rows.length-1;i>=0;i--){
  const b=rows[i];if(b.time<=cut)break
  if(b.signer!==address||b.time>now)continue
  hours[Math.min(23,Math.floor((b.time-cut)/3600000))]++;total++
  if(recent.length<50)recent.push({id:b.id,height:b.height,timestamp:b.time})
 }
 return {complete,stale:!fresh,throughHeight:last?.height??null,throughTime:last?.time??null,fromTime:first?.time??null,
  blocks24h:complete?total:null,observedBlocks:rows.length?total:null,hourly:complete?hours:null,recent,latest:recent[0]??null}
}
import {DatabaseSync} from 'node:sqlite'
export function indexer(clock,read,path=':memory:'){
 const db=new DatabaseSync(path)
 db.exec(`PRAGMA busy_timeout=3000;
 PRAGMA journal_mode=WAL;
 PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS mainnet_v1(
 height INTEGER PRIMARY KEY,time INTEGER NOT NULL,signer TEXT NOT NULL,
 id TEXT NOT NULL,previous TEXT NOT NULL) STRICT;`)
 if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Producer SQLite integrity check failed')
 const insert=db.prepare('INSERT INTO mainnet_v1 VALUES (?,?,?,?,?)')
 const prune=db.prepare('DELETE FROM mainnet_v1 WHERE height < ?')
 const readAll=()=>db.prepare('SELECT * FROM mainnet_v1 ORDER BY height').all()
 let rows=readAll(),synced=0,timer,running=false,cap=100,anchor,checked=0,failures=0
 for(let i=0;i<rows.length;i++){
  const b=rows[i]
  check(b.height>0&&validId(b.id)&&validId(b.previous)&&b.time>1e12&&decodeAddress(b.signer)&&(!i||joins(rows[i-1],b)))
 }
 // Keep one boundary header for proving coverage at the start of the window.
 function commit(add,back,reset,now){
  const cut=now-day
  let boundary=0
  for(const group of [reset?[]:rows,add]){
   if(group.length&&group[0].time<=cut){
    let lo=0,hi=group.length
    while(lo+1<hi){const m=(lo+hi)>>1;if(group[m].time<=cut)lo=m;else hi=m}
    boundary=Math.max(boundary,group[lo].height)
   }
  }
  if(!add.length&&(!rows.length||boundary<=rows[0].height))return
  db.exec('BEGIN IMMEDIATE')
  try{
   if(reset)db.exec('DELETE FROM mainnet_v1')
   for(const b of add)insert.run(b.height,b.time,b.signer,b.id,b.previous)
   if(boundary)prune.run(boundary)
   db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');console.error('Producer SQLite write failed',e.code);throw e}
  if(reset){rows=[];synced=0}
  if(back)rows.unshift(...add);else rows.push(...add)
  if(boundary&&rows.length)rows.splice(0,Math.max(0,boundary-rows[0].height))
 }
 commit([],false,false,clock())
 if(path!==':memory:')console.info('Producer SQLite r53 ready, restored',rows.length,'through',rows.at(-1)?.height??0)
 async function step(){
  const now=clock()
  commit([],false,false,now)
  await read(async call=>{
   const batch=async(start,n)=>decodeBatch(await call('block_store.get_blocks_by_height',{
    head_block_id:anchor.id,ancestor_start_height:String(start),num_blocks:n,return_block:true,return_receipt:false}),start,n,clock())
   const tip=rows.at(-1)
   if(!anchor||now-checked>=30000){
    const h=await call('chain.get_head_info'),lib=uint(h.last_irreversible_block)
    check(validId(h.head_topology.id)&&lib>0&&lib<=uint(h.head_topology.height)&&Math.abs(now-uint(h.head_block_time))<180000)
    check(!tip||lib>=tip.height)
    anchor={id:h.head_topology.id,lib}
    if(tip&&lib===tip.height){
     check((await batch(lib,1))[0].id===tip.id)
     synced=now
    }
    checked=now
   }
   const lib=anchor.lib
   const reset=!!tip&&tip.time<=now-day&&lib-tip.height>cap
   if(!tip||tip.height<lib){
    const start=tip&&!reset?tip.height+1:Math.max(1,lib-cap+1)
    const add=await batch(start,Math.min(cap,lib-start+1))
    check(!tip||reset||joins(tip,add[0]))
    commit(add,false,reset,now)
    if(rows.at(-1).height===lib)synced=clock()
   }else if(rows[0].time>now-day&&rows[0].height>1){
    const n=Math.min(rows[0].height-1,cap)
    const add=await batch(rows[0].height-n,n)
    check(joins(add.at(-1),rows[0]))
    commit(add,true,false,now)
   }
  })
  cap=Math.min(100,cap*2)
  return (rows[0]?.time<=now-day||rows[0]?.height===1)&&rows.at(-1)?.height===anchor.lib?30000:1000
 }
 async function pump(){
  if(running)return
  running=true;let delay=6000
  try{
   delay=await step()
   if(!timer||failures)console.info('Producer index advancing through',rows.at(-1)?.height)
   failures=0
  }catch{
   cap=Math.max(1,Math.floor(cap/2));anchor=null
   failures++;delay=Math.min(60000,6000*failures)
   if(failures===1||failures%10===0)console.warn('Producer index retry',failures,'through',rows.at(-1)?.height??0)
  }finally{running=false;timer=setTimeout(pump,delay).unref()}
 }
 return {step,get:address=>stats(rows,address,clock(),synced),start(){if(!timer&&!running)pump()},
  close(){clearTimeout(timer);db.close()}}
}
export function extend(handlers,fetchJson,clock){
 const cache=createCache({clock}),requests=[],verified=new Map(),checking=new Map()
 let node=0
 async function read(fn,background=false){
  for(let i=0;i<nodes.length;i++){
   const idx=(node+i)%nodes.length,url=nodes[idx]
   const signal=AbortSignal.timeout(background?7900:2200)
   async function call(method,params={}){
    const t=clock()
    while(requests.length&&requests[0]<t-60000)requests.shift()
    if(requests.length>=210)throw fail(429,'provider_limit')
    requests.push(t)
    const r=await fetchJson(url,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal})
    check(r?.id===1&&r.jsonrpc==='2.0'&&!r.error&&r.result&&typeof r.result==='object')
    return r.result
   }
   try{
    if(!(verified.get(url)>clock())){
     if(!checking.has(url))checking.set(url,(async()=>{
     check((await call('chain.get_chain_id')).chain_id===chain)
     const head=await call('chain.get_head_info')
     check(Math.abs(clock()-uint(head.head_block_time))<180000)
     verified.set(url,clock()+60000)
     })().finally(()=>checking.delete(url)))
     await checking.get(url)
    }
    const result=await fn(call);node=idx;return result
   }catch{}
  }
  throw fail(503,'provider_unavailable')
 }
 const persistent=process.env.OSP_PRODUCER_DB
 const index=indexer(clock,f=>read(f,true),persistent)
 if(persistent)index.start()
 const original=handlers.get('koinos/balance')
 const contract=(call,contract_id,entry_point,args='')=>call('chain.read_contract',{contract_id,entry_point,args})
 handlers.set('koinos/balance',async q=>{
  const raw=decodeAddress(q.address)
  if(!raw||Object.keys(q).length!==1)return original(q)
  index.start()
  const args=Buffer.concat([Buffer.from([10,25]),raw]).toString('base64url')
  const token=entry=>cache(entry+':'+q.address,{ttl:60000,stale:300000},()=>read(async call=>{
   const r=await contract(call,vhp,entry,args)
   return {atoms:String(balanceAtoms(r.result)),asOf:new Date(clock()).toISOString()}
  })).catch(()=>null)
  const config=cache('pob',{ttl:60000,stale:300000},()=>read(async call=>{
   const values=await Promise.all([0xfcf7a68f,0x5fd7ac0f].map(x=>contract(call,pob,x)))
   return {...consensus(...values.map(r=>r.result)),asOf:new Date(clock()).toISOString()}
  })).catch(()=>null)
  const [k,a,b,c]=await Promise.all([original(q),token(1550980247),token(0x629f31e6),config])
  const interval=b&&c&&!b.stale&&!c.stale?rate(c.difficulty,c.quantumMs,b.atoms):null
  return {...k,vhpAtoms:a?.atoms??null,effectiveVhpAtoms:b?.atoms??null,vhpAsOf:a?.asOf??null,
   vhpStale:!a||!b||a.stale||b.stale,consensus:c,expectedIntervalMs:interval,
   expectedBlocksPerDay:interval?86400000/interval:null,production:index.get(q.address)}
 })
}
'''
test=r'''import {indexer} from './producers.mjs'
import {strict as assert} from 'node:assert'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
const dir=mkdtempSync(tmpdir()+'/osp53-'),file=dir+'/db'
const now=Date.now(),address='1MbsVfNw6yzQqA8499d8KQj8qdLyRs8CzW',hash=h=>'0x1220'+h.toString(16).padStart(64,'0')
let tip=30000,hits=0
function block(height){const id=hash(height);return {block_id:id,block:{id,header:{signer:address,height,timestamp:now-(30000-height)*3000-60000,previous:hash(height-1)}}}}
function call(method,params){
 if(method==='chain.get_chain_id')return {chain_id:'EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA=='}
 if(method==='chain.get_head_info')return {last_irreversible_block:tip,head_block_time:t,head_topology:{id:hash(tip+10),height:tip+10}}
 if(method==='block_store.get_blocks_by_height'){hits++;return {block_items:Array.from({length:params.num_blocks},(_,i)=>block(+params.ancestor_start_height+i))}}
 if(method==='chain.read_contract')return {result:params.entry_point===0xfcf7a68f?'CkQKIhIgLBZM6_WZVuFWEPxyL_-6eIdxG3JWwxlzQZvjaxSU7nASEAAAAAAAAAAABMimEb69oQsYsLTm1qg0IIDM4t-sNA==':params.entry_point===0x5fd7ac0f?'Cg0ItbICEIjKHhi4FyAK':'CAg='}
 throw Error()
}
let t=now,invalid=false,start
const open=()=>indexer(()=>t,f=>f((m,p)=>{
 const r=call(m,p)
 if(r.block_items){
  start=+p.ancestor_start_height
  if(invalid)r.block_items[0].block.header.previous=hash(1)
 }
 return r
}),file)
let idx=open()
for(let i=0;i<10;i++)await idx.step()
idx.close()
idx=open()
assert.equal(idx.get(address).observedBlocks,1000)
assert.equal(idx.get(address).stale,true)
await idx.step()
assert.equal(start,28901)
for(let i=0;i<277;i++)await idx.step()
assert.equal(idx.get(address).blocks24h,28780)
idx.close()
t+=60000;tip+=20;invalid=true
idx=open()
await assert.rejects(idx.step())
idx.close()
invalid=false;idx=open()
assert.equal(idx.get(address).throughHeight,30000)
await idx.step()
assert.equal(start,30001)
assert.equal(idx.get(address).blocks24h,28780)
idx.close()
idx=open()
assert.equal(idx.get(address).fromTime,t-86400000)
idx.close()
t+=90000000;tip+=30000
idx=open()
await idx.step()
assert.equal(start,tip-99)
assert.equal(idx.get(address).observedBlocks,100)
assert.equal(idx.get(address).blocks24h,null)
idx.close()
rmSync(dir,{recursive:true})
console.log('SQLite resume, continuity, retention and long outage passed')
'''
if __name__=='__main__':
 try:main()
 except Exception as e:sys.exit('Stopped. '+str(e))
