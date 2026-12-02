import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { AccountPage } from "./AccountPage";
const h=vi.hoisted(()=>({client:{state:{},membershipQuote:vi.fn(),creditQuote:vi.fn(),pay:vi.fn(),call:vi.fn(),reconcile:vi.fn()},refresh:vi.fn(),error:""}));
vi.mock("../session",()=>({useSubmitContext:()=>({})}));
vi.mock("./useKai",()=>({useKai:()=>({client:h.client,overview:{credits:{free:{available:"10000000"},membership:{available:"0"},purchased:{available:"250000000"}},membership:{values:[],pending:[]},usage:[]},loading:false,error:h.error,setError:vi.fn(),refresh:h.refresh,redraw:vi.fn()})}));
let root:ReturnType<typeof createRoot>|undefined,box:HTMLDivElement;
afterEach(async()=>{await act(async()=>root?.unmount());box?.remove();vi.clearAllMocks();});
async function render(){box=document.createElement("div");document.body.append(box);root=createRoot(box);await act(async()=>root!.render(<MemoryRouter><AccountPage/></MemoryRouter>));}
function button(text:string){return [...box.querySelectorAll("button")].find(b=>b.textContent===text)!;}
it("shows the approved annual prices and totals; choosing a plan reviews before signing",async()=>{
  h.client.membershipQuote.mockResolvedValue({kind:"membership",label:"Silver · 12 months",amount:"24000000000",totalCents:6000,expiresAt:Date.now()+300000,operations:[]});h.client.pay.mockResolvedValue("Purchase confirmed.");
  await render();const plans=[...box.querySelectorAll(".membership-plan")];
  expect(plans.map(p=>p.querySelector<HTMLImageElement>("img.verification-badge")?.getAttribute("src"))).toEqual(expect.arrayContaining([expect.stringContaining("silver.webp"),expect.stringContaining("gold.webp"),expect.stringContaining("diamond.webp")]));
  expect(plans.map(p=>p.querySelector(".membership-price")?.textContent)).toEqual(["$5.00/ month","$7.00/ month","$9.00/ month"]);
  expect(plans.map(p=>p.querySelector("p")?.textContent)).toEqual(["$60.00 paid upfront","$84.00 paid upfront","$108.00 paid upfront"]);
  expect(h.client.call).not.toHaveBeenCalled();expect(h.client.pay).not.toHaveBeenCalled();
  await act(async()=>button("Choose Silver").click());expect(h.client.membershipQuote).toHaveBeenCalledWith(1,12);expect(h.client.pay).not.toHaveBeenCalled();
  expect(box.querySelector('[aria-label="Review payment"]')?.textContent).toContain("240 KOIN");
  await act(async()=>button("Confirm purchase").click());expect(h.client.pay).toHaveBeenCalledTimes(1);
});
it("switches billing terms without changing the monthly credit entitlement",async()=>{
  await render();await act(async()=>button("Every 6 months").click());
  expect([...box.querySelectorAll(".membership-price")].map(p=>p.textContent)).toEqual(["$5.50/ month","$7.50/ month","$9.50/ month"]);
  expect(box.textContent).toContain("$33.00 paid upfront");expect(box.textContent).toContain("1,000 KAI credits every month");
  await act(async()=>button("Quarterly").click());expect(box.textContent).toContain("$18.00 paid upfront");
  await act(async()=>button("Monthly").click());expect([...box.querySelectorAll(".membership-price")].map(p=>p.textContent)).toEqual(["$7.00/ month","$9.00/ month","$11.00/ month"]);
});
