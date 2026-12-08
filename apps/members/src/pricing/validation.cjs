"use strict";
// Integer-only USD conversion for Open Social's chosen public vKOIN reference.
const {MARKET}=require("./market.cjs"),{uint,limits}=require("./amounts.cjs");
const SCALE=10n**24n,USD=100000000n,HASH=/^0x[0-9a-f]{64}$/;
function config(policy){
 if(!policy||policy.version!==1||policy.windowSeconds!==0||policy.maxPriceAgeMs!==1800000||policy.maxQuoteMs!==60000||policy.maxUsdtAgeMs!==86400000||policy.maxUsdtDeviationBps!==100||policy.maxSlippageBps!==200||policy.minLiquidity!=="1000000000000"||policy.minProbeUsdtAtoms!=="10000000"||!/^ethereum:chainlink:0x[0-9a-f]{40}$/.test(policy.usdtSource))throw Error("Pinned Open Social price policy required");
 return policy;
}
function price(value){const s=BigInt(value);if(s<=0n||s>=1n<<160n)throw Error("Invalid pool price");return s*s*100n*SCALE/(1n<<192n);}
function validate({policy,snapshot,usdt,now}){
 const p=config(policy);
 if(!Number.isSafeInteger(now)||!snapshot||!Number.isSafeInteger(snapshot.number)||snapshot.number<1||snapshot.canonical!==true||!HASH.test(snapshot.hash)||snapshot.stateBlockHash!==snapshot.hash||snapshot.depthBlockHash!==snapshot.hash||!Number.isSafeInteger(snapshot.timestamp)||snapshot.timestamp*1000>now||now-snapshot.timestamp*1000>=p.maxPriceAgeMs)throw Error("Current finalized pool observation required");
 const active=BigInt(snapshot.liquidity);if(active<BigInt(p.minLiquidity)||active>=1n<<128n)throw Error("Pool liquidity unavailable");
 const spot=price(snapshot.sqrtPriceX96),probe=BigInt(snapshot.probeUsdtAtoms),buy=BigInt(snapshot.buyVkoinAtoms);
 if(probe<BigInt(p.minProbeUsdtAtoms)||buy<=0n)throw Error("Executable USDT reference required");
 const expected=probe*100n*SCALE*990000n/(spot*1000000n),deviation=buy>expected?buy-expected:expected-buy;
 if(expected<=0n||deviation*10000n>expected*BigInt(p.maxSlippageBps))throw Error("Pool quote exceeds the price deviation limit");
 if(!usdt||usdt.source!==p.usdtSource||!HASH.test(usdt.evidenceHash)||!Number.isSafeInteger(usdt.observedAt)||usdt.observedAt>now||now-usdt.observedAt>=p.maxUsdtAgeMs||usdt.validUntil<=now)throw Error("Fresh USDT/USD round required");
 const stable=BigInt(usdt.usdAtoms),stableDeviation=stable>USD?stable-USD:USD-stable;
 if(stable<=0n||stableDeviation*10000n>USD*BigInt(p.maxUsdtDeviationBps))throw Error("USDT/USD is outside the conversion range");
 const usdPerKoin=uint(spot*stable/SCALE);if(!usdPerKoin)throw Error("Pool price is below USD precision");
 const expiresAt=Math.min(now+p.maxQuoteMs,snapshot.timestamp*1000+p.maxPriceAgeMs,usdt.observedAt+p.maxUsdtAgeMs,usdt.validUntil);
 if(expiresAt<=now)throw Error("Membership price observation expired");
 return {usdPerKoin:String(usdPerKoin),...limits(String(usdPerKoin)),observedAt:snapshot.timestamp*1000,expiresAt,windowSeconds:0,
  anchorHash:snapshot.hash,referenceKind:"vkoin-one-to-one",sources:[{source:"ethereum:uniswap-v4",poolId:MARKET.poolId,anchorHash:snapshot.hash},{source:usdt.source,evidenceHash:usdt.evidenceHash}]};
}
module.exports={config,price,validate,SCALE};
