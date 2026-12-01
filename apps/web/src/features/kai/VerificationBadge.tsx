import { createContext, useContext, useEffect, useState } from "react";
import { activeMembership, MEMBERSHIP_PLANS, type ProtocolClient, type MembershipPurchase } from "@osp/sdk";
export const VerificationContext=createContext<ProtocolClient|undefined>(undefined);

const cache=new WeakMap<ProtocolClient,Map<string,{at:number;value:Promise<MembershipPurchase[]>}>>();
function memberships(client:ProtocolClient,account:string) {
  let map=cache.get(client);if(!map){map=new Map();cache.set(client,map);}
  const old=map.get(account);if(old&&Date.now()-old.at<60000)return old.value;
  const value=client.reads.token.get_membership({account}).then(r=>r?.values || []).catch(()=>[]);
  if(map.size>1000)map.clear();map.set(account,{at:Date.now(),value});return value;
}
export function VerificationBadge({account}:{account:string}) {
  const client=useContext(VerificationContext),[tier,setTier]=useState(0);
  useEffect(()=>{
    let disposed=false,timer:ReturnType<typeof setTimeout>;setTier(0);
    const refresh=async()=>{
      if(!client?.deployment.memberships)return;const values=await memberships(client,account);if(disposed)return;
      const member=activeMembership(values);setTier(member?.quote.tier || 0);
      const remaining=member?Math.max(1000,Number(member.periods.at(-1))-Date.now()):60000;
      timer=setTimeout(()=>void refresh(),Math.min(60000,remaining));
    };void refresh();return()=>{disposed=true;clearTimeout(timer);};
  },[client,account]);
  const plan=MEMBERSHIP_PLANS.find(p=>p.tier===tier);
  return plan?<span className={`verification-badge verification-${plan.name.toLowerCase()}`} role="img" aria-label={`${plan.name} membership`} title={`${plan.name} paid membership`}>✓</span>:null;
}
