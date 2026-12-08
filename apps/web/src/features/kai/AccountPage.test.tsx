import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { AccountPage } from "../members/AccountPage";
const h=vi.hoisted(()=>({client:{state:{},membershipQuote:vi.fn(),creditQuote:vi.fn(),pay:vi.fn(),call:vi.fn(),reconcile:vi.fn()},member:{state:{},membershipQuote:vi.fn(),pay:vi.fn()},memberRefresh:vi.fn(),refresh:vi.fn(),error:"",offline:false}));
vi.mock("../session",()=>({useSubmitContext:()=>({})}));
vi.mock("./useKai",()=>({useKai:()=>({client:h.offline?undefined:h.client,overview:h.offline?undefined:{credits:{free:{available:"10000000"},membership:{available:"0"},purchased:{available:"250000000"}},membership:{values:[],pending:[]},usage:[]},loading:false,error:h.offline?"AI service is unavailable":h.error,setError:vi.fn(),refresh:h.refresh,redraw:vi.fn()})}));
vi.mock("../members/useMembers",()=>({useMembers:()=>({client:h.member,overview:{membership:{values:[]},purchasePricing:{label:"Uniswap v4 vKOIN/USDT",state:"ready"}},error:"",setError:vi.fn(),loading:false,refresh:h.memberRefresh})}));
let root:ReturnType<typeof createRoot>|undefined,box:HTMLDivElement;
afterEach(async()=>{await act(async()=>root?.unmount());box?.remove();vi.clearAllMocks();h.offline=false;});
async function render(){box=document.createElement("div");document.body.append(box);root=createRoot(box);await act(async()=>root!.render(<MemoryRouter><AccountPage/></MemoryRouter>));}
function button(text:string){return [...box.querySelectorAll("button")].find(b=>b.textContent===text)!;}
it("shows the approved annual prices and totals; choosing a plan reviews before signing",async()=>{
  h.member.membershipQuote.mockResolvedValue({kind:"membership",label:"Silver · 12 months",amount:"24000000000",totalCents:6000,expiresAt:Date.now()+300000,operations:[]});h.member.pay.mockResolvedValue("Purchase confirmed.");
  await render();const plans=[...box.querySelectorAll(".membership-plan")];
  expect(plans.map(p=>p.querySelector<HTMLImageElement>("img.verification-badge")?.getAttribute("src"))).toEqual(expect.arrayContaining([expect.stringContaining("silver.webp"),expect.stringContaining("gold.webp"),expect.stringContaining("diamond.webp")]));
  expect(plans.map(p=>p.querySelector(".membership-price")?.textContent)).toEqual(["$5.00/ month","$7.00/ month","$9.00/ month"]);
  expect(plans.map(p=>p.querySelector("p")?.textContent)).toEqual(["$60.00 paid upfront","$84.00 paid upfront","$108.00 paid upfront"]);
  expect(h.client.call).not.toHaveBeenCalled();expect(h.member.pay).not.toHaveBeenCalled();
  await act(async()=>button("Choose Silver").click());expect(h.member.membershipQuote).toHaveBeenCalledWith(1,12);expect(h.member.pay).not.toHaveBeenCalled();
  expect(box.querySelector('[aria-label="Review payment"]')?.textContent).toContain("240 KOIN");
  await act(async()=>button("Confirm purchase").click());expect(h.member.pay).toHaveBeenCalledTimes(1);
});
it("switches billing terms without changing the monthly credit entitlement",async()=>{
  await render();await act(async()=>button("Every 6 months").click());
  expect([...box.querySelectorAll(".membership-price")].map(p=>p.textContent)).toEqual(["$5.50/ month","$7.50/ month","$9.50/ month"]);
  expect(box.textContent).toContain("$33.00 paid upfront");expect(box.textContent).toContain("1,000 KAI credits every month");
  await act(async()=>button("Quarterly").click());expect(box.textContent).toContain("$18.00 paid upfront");
  await act(async()=>button("Monthly").click());expect([...box.querySelectorAll(".membership-price")].map(p=>p.textContent)).toEqual(["$7.00/ month","$9.00/ month","$11.00/ month"]);
});

it("membership purchases stay available when the KAI service is unavailable",async()=>{
 h.offline=true;h.member.membershipQuote.mockResolvedValue({kind:"membership",label:"Silver",amount:"24000000000",totalCents:6000,expiresAt:Date.now()+60000,operations:[]});h.member.pay.mockResolvedValue("Membership purchase confirmed.");
 await render();expect(button("Choose Silver").disabled).toBe(false);await act(async()=>button("Choose Silver").click());
 await act(async()=>button("Confirm purchase").click());expect(h.member.pay).toHaveBeenCalledTimes(1);expect(h.client.pay).not.toHaveBeenCalled();expect(h.client.membershipQuote).not.toHaveBeenCalled();
});
