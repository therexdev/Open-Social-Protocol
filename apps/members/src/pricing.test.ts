import {it,expect,afterEach} from "vitest";
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {MembershipPriceOracle} from "./pricing/oracle.cjs";
import {usdtObservation} from "./pricing/reader.cjs";
import PIN from "./pricing/policy.json";
const cleanup:Array<()=>Promise<void>|void>=[];afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const hash=(n:number)=>"0x"+n.toString(16).padStart(64,"0"),abi=(values:bigint[])=>"0x"+values.map(n=>n.toString(16).padStart(64,"0")).join("");
function fixture(){
 const root=mkdtempSync(join(tmpdir(),"osp-price-")),file=join(root,"pricing","cache.json"),clock={now:1800000000000};cleanup.push(()=>rmSync(root,{recursive:true,force:true}));
 const anchor=()=>({number:Math.floor(clock.now/60000),hash:hash(Math.floor(clock.now/60000)),parentHash:hash(Math.floor(clock.now/60000)-1),timestamp:Math.floor(clock.now/1000)});
 const create=()=>{const oracle=new MembershipPriceOracle({cacheFile:file,clock:()=>clock.now,fetchImpl:async()=>{throw Error("No live network in isolated price test");}});cleanup.push(()=>oracle.close());
  oracle.readers=[0,1].map(()=>({finalized:async()=>anchor(),canonical:async()=>{},market:async()=>{},observation:async()=>({...anchor(),canonical:true,stateBlockHash:anchor().hash,depthBlockHash:anchor().hash,sqrtPriceX96:String(1n<<96n),liquidity:"1000000000000",probeUsdtAtoms:"10000000",buyVkoinAtoms:"9900000"}),usdt:async()=>usdtObservation({feed:PIN.usdtFeed,anchorHash:anchor().hash,decimals:abi([8n]),round:abi([1n,100000000n,BigInt(anchor().timestamp-10),BigInt(anchor().timestamp-10),1n])},{feed:PIN.usdtFeed,source:PIN.policy.usdtSource,policy:PIN.policy,anchor:anchor()})})) as never;
  return oracle;};return {file,clock,create,anchor};
}
it("verifies matching finalized pool data and immediately restores it without network or renewing its observation time",async()=>{
 const f=fixture(),oracle=f.create(),first=await oracle.read();expect(first.usdPerKoin).toBe("10000000000");expect(first.windowSeconds).toBe(0);await oracle.close();f.clock.now+=2000;
 const restored=f.create();for(const reader of restored.readers)reader.finalized=async()=>{throw Error("Must use saved observation");};expect((await restored.read()).observedAt).toBe(first.observedAt);expect(restored.status().usingSavedPrice).toBe(true);
});
it("uses valid cached evidence through a transport outage, then stops new pricing at its original age limit",async()=>{
 const f=fixture(),oracle=f.create(),first=await oracle.read();f.clock.now+=61000;
 for(const reader of oracle.readers)reader.finalized=async()=>{throw Object.assign(Error("offline"),{code:"PRICE_RPC_UNAVAILABLE"});};
 await oracle.refresh();expect((await oracle.read()).observedAt).toBe(first.observedAt);f.clock.now+=PIN.policy.maxPriceAgeMs;
 await expect(oracle.read()).rejects.toThrow();expect(oracle.status().state).toBe("unavailable");expect(existsSync(f.file)).toBe(false);
});
it("provider disagreement invalidates the saved price across a restart",async()=>{
 const f=fixture(),oracle=f.create();await oracle.read();f.clock.now+=61000;oracle.readers[1]!.observation=async()=>({} as never);
 await expect(oracle.refresh()).rejects.toThrow(/disagree/);expect(existsSync(f.file)).toBe(false);expect(f.create().status().state).toBe("unavailable");
});
it("damaged or clock-rewound saved evidence cannot authorize a new price",async()=>{
 const f=fixture(),oracle=f.create();await oracle.read();await oracle.close();const original=readFileSync(f.file);const changed=JSON.parse(original.toString());changed.snapshot.snapshot.buyVkoinAtoms="1";writeFileSync(f.file,JSON.stringify(changed));expect(f.create().status().state).toBe("unavailable");
 writeFileSync(f.file,original);f.clock.now--;expect(f.create().status().state).toBe("unavailable");
});
