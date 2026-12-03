import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PostCard } from "./Post";
import type { FeedItem } from "../shared/protocol";
import { rpc } from "../shared/rpc";
vi.mock("../shared/rpc",()=>({rpc:vi.fn()}));

it("shows heart appreciation and earned OSAT without voting or an emoji menu, and ignores synthetic reaction clicks",async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  const item:FeedItem={postId:"a".repeat(43)+"=",contentHash:"b".repeat(43)+"=",author:"alice",authorName:"Alice",viewer:"bob",audience:0,epoch:0,createdAt:"1",versionNumber:1,status:"plain",text:"A current OpenSocial post",reactions:9,hearts:3,appreciationEarned:"250000000",replyCount:2,labels:[]};
  const box=document.createElement("div"),root=createRoot(box);document.body.append(box);
  try {
    await act(async()=>root.render(<PostCard item={item}/>));
    const heart=box.querySelector<HTMLButtonElement>('[aria-label="Appreciate"]')!;
    expect(heart.textContent).toBe("3");expect(heart.querySelector(".appreciation-icon")).not.toBeNull();
    expect(box.querySelector('[aria-label="Earned 2.5 OSAT"]')).not.toBeNull();
    expect(box.textContent).not.toMatch(/upvote|downvote/i);expect(box.querySelector(".reaction-bubble")).toBeNull();
    await act(async()=>heart.click());expect(rpc).not.toHaveBeenCalled();
    await act(async()=>root.render(<PostCard item={{...item,liked:true,viewerReaction:1}}/>));
    expect(box.querySelector('[aria-label="Remove appreciation"]')?.getAttribute("aria-pressed")).toBe("true");
  } finally {await act(async()=>root.unmount());box.remove();vi.clearAllMocks();}
});
