import { beforeEach, expect, it, vi } from "vitest";
import { Signer, contentReference, contentReferenceUri, utf8, type GameClaim } from "@osp/sdk";
import { ClaimsClient, correctGameClaim } from "./client";
const f = vi.hoisted(()=>({upload:vi.fn(),plan:vi.fn(),submit:vi.fn()}));
vi.mock("../../api/mediaStorage",()=>({uploadStoredMedia:f.upload}));
vi.mock("../composer/publish",()=>({buildPublishPlan:f.plan}));
vi.mock("../../tx/submit",async original=>({...await original<typeof import("../../tx/submit")>(),submitAction:f.submit}));
const signer = Signer.fromSeed("admin-unit-fixture"), account=signer.getAddress();
function fixture() {
  const claim:GameClaim={id:"AQ".repeat(21)+"A",author:account,resolver:account,statement:"A test prediction",createdAt:1,closesAt:100,confirmsAt:200,expiresAt:1000,agrees:1,disagrees:0,rulesVersion:2,resultRevision:"3",resolution:{outcome:"yes",resolvedAt:300,resolver:account,explanation:"Owner result",evidenceUrl:""}};
  const game={now:500,protocol:{chainId:"admin-test-chain"},adminStatus:vi.fn().mockResolvedValue({enabled:true,account}),get:vi.fn().mockImplementation(async()=>({...claim}))} as unknown as ClaimsClient;
  return {game,claim,me:{account,signer} as any,indexer:{} as any,keys:{} as any,outcome:"no" as const,reason:"The official result contradicts the original answer."};
}
beforeEach(()=>{localStorage.clear();f.upload.mockReset().mockResolvedValue(undefined);f.plan.mockReset().mockResolvedValue({operations:[]});f.submit.mockReset().mockImplementation(async(_ctx,_ops,options)=>{await options.beforeSubmit?.();return {transaction:{id:"test-only"},receipt:{}};});});
it("checks authority, timing, current revision and public reason before uploading or signing",async()=>{
  for(const change of [
    (d:ReturnType<typeof fixture>)=>{d.reason="short";},
    (d:ReturnType<typeof fixture>)=>{vi.mocked(d.game.adminStatus).mockResolvedValue({enabled:false,account});},
    (d:ReturnType<typeof fixture>)=>{vi.mocked(d.game.adminStatus).mockResolvedValue({enabled:true,account:"different"});},
    (d:ReturnType<typeof fixture>)=>{d.claim.confirmsAt=600;},
    (d:ReturnType<typeof fixture>)=>{vi.mocked(d.game.get).mockResolvedValue({...d.claim,resultRevision:"4"});},
    (d:ReturnType<typeof fixture>)=>{vi.mocked(d.game.get).mockResolvedValue({...d.claim,resultConfirming:true});},
    (d:ReturnType<typeof fixture>)=>{vi.mocked(d.game.get).mockResolvedValue({...d.claim,resolution:{...d.claim.resolution!,outcome:"unconfirmed"}});},
  ]) {const d=fixture();change(d);await expect(correctGameClaim(d)).rejects.toThrow();}
  expect(f.upload).not.toHaveBeenCalled();expect(f.submit).not.toHaveBeenCalled();
});
it("publishes a hash-addressed public explanation with the displayed revision and original outcome",async()=>{
  const d=fixture();await correctGameClaim(d);
  const bytes=f.upload.mock.calls[0]![2] as Uint8Array;
  expect(JSON.parse(new TextDecoder().decode(bytes))).toMatchObject({version:3,claimId:d.claim.id,outcome:"no",adminCorrection:true,reason:d.reason,previousRevision:"3",previousOutcome:1});
  expect(f.plan.mock.calls[0]![0].forecastResolution).toMatchObject({outcome:2,admin_correction:true,expected_revision:"3",expected_outcome:1,evidence_ref:contentReferenceUri(contentReference(bytes))});
  expect(f.submit.mock.calls[0]![0].payment).toBe('sponsor-only');
  expect(d.game.adminStatus).toHaveBeenCalledTimes(2);
});
it("rechecks revocation immediately before submission",async()=>{
  const d=fixture();vi.mocked(d.game.adminStatus).mockResolvedValueOnce({enabled:true,account}).mockResolvedValue({enabled:false});
  await expect(correctGameClaim(d)).rejects.toThrow('configured result admin');
  expect(d.game.adminStatus).toHaveBeenCalledTimes(2);
});
it("requires both contract capabilities and an enabled admin",async()=>{
  const protocol:any={reads:{publications:{get_claims_contract:vi.fn().mockResolvedValue({admin_version:0})}}};
  const game=new ClaimsClient(protocol);vi.spyOn(game,'ready').mockResolvedValue({} as any);
  const read=vi.spyOn(game,'read').mockResolvedValue({admin_version:1,result_admin:account});
  expect((await game.adminStatus()).enabled).toBe(false);
  protocol.reads.publications.get_claims_contract.mockResolvedValue({admin_version:1});
  expect(await game.adminStatus()).toEqual({enabled:true,account});
  read.mockResolvedValue({admin_version:1,result_admin:""});expect((await game.adminStatus()).enabled).toBe(false);
});
it("verifies public reasons against the on-chain hash, claim and outcome",async()=>{
  const d=fixture(),bytes=utf8(JSON.stringify({version:3,claimId:d.claim.id,outcome:"no",adminCorrection:true,reason:d.reason}));
  const load=vi.fn().mockResolvedValue(bytes),game=new ClaimsClient({contracts:{contentLoader:load}} as any),ref=contentReferenceUri(contentReference(bytes));
  expect(await game.resultExplanation(ref,d.claim.id,"no",true)).toBe(d.reason);
  expect(await game.resultExplanation(ref,d.claim.id,"yes",true)).toContain('unavailable');
  load.mockResolvedValue(utf8('tampered'));expect(await game.resultExplanation(ref,d.claim.id,"no",true)).toContain('unavailable');
});
