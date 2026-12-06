import {expect,it} from "vitest";
import {notificationDestination,notificationPreview} from "./notifications.js";
import {toBase64url} from "./encoding.js";

it("uses the same targets for friend requests, comments, music and security events",()=>{
  const track=new Uint8Array(32).fill(4),song=toBase64url(new Uint8Array([1,...track])),comment=toBase64url(new Uint8Array([2,...track,...track]));
  const n={id:"17",kind:"reply",actor:"rex",postId:"parent",data:{replyId:"comment"}};
  expect(notificationPreview(n,"Rex")).toMatchObject({body:"Rex replied to your post.",url:"/post/comment",tag:"opensocial-activity-17"});
  expect(notificationDestination({...n,data:{}})).toBe("/post/parent#post-comments");
  expect(notificationDestination({...n,postId:song})).toBe(`/music/${toBase64url(track)}`);
  expect(notificationDestination({...n,postId:comment})).toBe(`/music/${toBase64url(track)}#track-comments`);
  expect(notificationDestination({...n,kind:"friend_request"})).toBe("/friends?tab=requests#friend-request-rex");
  expect(notificationDestination({...n,kind:"friend_accepted"})).toBe("/u/rex");
  expect(notificationDestination({...n,kind:"device"})).toBe("/settings?section=devices");
  expect(notificationDestination({kind:"role",actor:"rex"})).toBe("/spaces");
});

it("describes activity and OSAT amounts without copying event content",()=>{
  const n={id:"18",actor:"rex",postId:"post",data:{value:"25000000",comment:true,text:"private body",keyPackageRef:"private key"}};
  expect(notificationPreview({...n,kind:"appreciation"},"Rex").body).toBe("Rex sent you 0.25 OSAT for your comment.");
  for(const kind of ["friend_request","friend_accepted","reaction","reply","keys","role","label","recovery","device","unknown"]){
    const preview=notificationPreview({...n,kind},"Rex\n\u202E");
    expect(preview.title).not.toBe("OpenSocial");expect(JSON.stringify(preview)).not.toMatch(/private body|private key|\u202e/);
  }
  expect(()=>notificationPreview({...n,kind:"appreciation",data:{value:"99999999999999999999"}})).not.toThrow();
  expect(notificationPreview({...n,kind:"reply"}).body).toContain("Someone replied");
});
