import {act} from "react";
import {createRoot} from "react-dom/client";
import {afterEach,beforeEach,expect,it} from "vitest";
import {useTabNotificationCounter} from "./tabCounter";
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
function Counter({count}:{count:number}){useTabNotificationCounter(count);return null;}
beforeEach(()=>{document.title="Feed · Open Social";host=document.createElement("div");root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());});
const render=(count:number)=>act(async()=>root.render(<Counter count={count}/>));
it("keeps an unread tab count across route and social-preview title changes, then clears it after reading",async()=>{
  await render(3);expect(document.title).toBe("(3) Feed · Open Social");
  await act(async()=>{document.title="A public post · Open Social";});expect(document.title).toBe("(3) A public post · Open Social");
  await render(4);expect(document.title).toBe("(4) A public post · Open Social");
  await render(0);expect(document.title).toBe("A public post · Open Social");
});
it("caps the count and restores the route title when the account locks or the app unmounts",async()=>{
  await render(123);expect(document.title).toBe("(99+) Feed · Open Social");
  await act(async()=>root.render(null));expect(document.title).toBe("Feed · Open Social");
});
