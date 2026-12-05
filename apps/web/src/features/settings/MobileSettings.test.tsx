import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {MobileSettings} from './MobileSettings';
import {ChatApiError} from '../chat/service';
const fixture=vi.hoisted(()=>({service:{me:{account:'alice'},api:vi.fn()},snapshot:{ready:true,connected:true}}));
vi.mock('../chat/ChatProvider',()=>({useChat:()=>fixture}));
const available={available:true,enabled:false,publicKey:'AQID'};
let original:PropertyDescriptor|undefined,host:HTMLDivElement,root:ReturnType<typeof createRoot>;
let permission:ReturnType<typeof vi.fn>,postMessage:ReturnType<typeof vi.fn>,unsubscribe:ReturnType<typeof vi.fn>;
let subscription:any,pushManager:any;
const toggle=()=>host.querySelector<HTMLButtonElement>('[role=switch]')!;
const retry=()=>Array.from(host.querySelectorAll('button')).find(button=>button.textContent==='Check again')!;
const render=()=>act(async()=>root.render(<MobileSettings/>));
beforeEach(()=>{
 vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 Android');
 original=Object.getOwnPropertyDescriptor(navigator,'serviceWorker');
 permission=vi.fn().mockResolvedValue('granted');postMessage=vi.fn();unsubscribe=vi.fn().mockResolvedValue(true);
 subscription={toJSON:()=>({endpoint:'fixture',keys:{}}),unsubscribe};pushManager={getSubscription:vi.fn().mockResolvedValue(null),subscribe:vi.fn().mockResolvedValue(subscription)};
 const registration={pushManager,active:{postMessage}};
 Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{getRegistration:async()=>registration,ready:Promise.resolve(registration)}});
 vi.stubGlobal('PushManager',class {});vi.stubGlobal('Notification',{permission:'granted',requestPermission:permission});
 fixture.snapshot={ready:true,connected:true};fixture.service.api.mockReset();
 fixture.service.api.mockImplementation(async(_path,_body,method)=>method==='DELETE'?{ok:true}:available);
 host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
 await act(async()=>root.unmount());host.remove();
 if(original)Object.defineProperty(navigator,'serviceWorker',original);else delete (navigator as any).serviceWorker;
 vi.unstubAllGlobals();vi.restoreAllMocks();
});
it('requests permission only on a click, registers the active account, and unsubscribes when switched off',async()=>{
 await render();expect(permission).not.toHaveBeenCalled();expect(toggle().disabled).toBe(false);
 await act(async()=>toggle().click());expect(permission).toHaveBeenCalledTimes(1);expect(fixture.service.api).toHaveBeenCalledWith('/push',subscription.toJSON());expect(postMessage).toHaveBeenCalledWith({type:'PUSH_ACCOUNT',account:'alice'});expect(toggle().getAttribute('aria-checked')).toBe('true');expect(retry()).toBeUndefined();
 pushManager.getSubscription.mockResolvedValue(subscription);await act(async()=>toggle().click());expect(unsubscribe).toHaveBeenCalledTimes(1);expect(fixture.service.api).toHaveBeenCalledWith('/push',undefined,'DELETE');expect(postMessage).toHaveBeenCalledWith({type:'PUSH_ACCOUNT',account:null});expect(toggle().getAttribute('aria-checked')).toBe('false');expect(retry()).toBeUndefined();
});
it('identifies the live missing route and can check again after the server update without remounting',async()=>{
 fixture.service.api.mockRejectedValueOnce(new ChatApiError(404,'Not Found','Route GET:/api/chat/v1/push not found'));
 await render();expect(host.textContent).toContain('Phone notifications need a server update.');expect(host.textContent).not.toContain('when Chats reconnects');expect(toggle().disabled).toBe(true);expect(permission).not.toHaveBeenCalled();
 await act(async()=>retry().click());expect(toggle().disabled).toBe(false);expect(host.textContent).not.toContain('need a server update');expect(permission).not.toHaveBeenCalled();
 await act(async()=>toggle().click());expect(toggle().getAttribute('aria-checked')).toBe('true');
});
it('keeps Turn on usable after a temporary failure and requests permission before retrying the network',async()=>{
 fixture.service.api.mockRejectedValueOnce(new TypeError('Failed to fetch'));await render();
 expect(toggle().disabled).toBe(false);expect(host.textContent).toContain('Check your connection and try again.');
 permission.mockImplementation(()=>{expect(fixture.service.api).toHaveBeenCalledTimes(1);return Promise.resolve('granted');});
 await act(async()=>toggle().click());expect(toggle().getAttribute('aria-checked')).toBe('true');expect(permission).toHaveBeenCalledTimes(1);
});
it('automatically checks again on reconnection, returning to the app, and coming online',async()=>{
 fixture.service.api.mockRejectedValue(new TypeError('offline'));await render();fixture.service.api.mockResolvedValue(available);
 await act(async()=>window.dispatchEvent(new Event('online')));expect(fixture.service.api).toHaveBeenCalledTimes(2);expect(host.textContent).not.toContain('Could not connect');
 await act(async()=>window.dispatchEvent(new Event('focus')));expect(fixture.service.api).toHaveBeenCalledTimes(3);
 fixture.snapshot={ready:true,connected:false};await render();fixture.snapshot={ready:true,connected:true};await render();expect(fixture.service.api).toHaveBeenCalledTimes(5);expect(permission).not.toHaveBeenCalled();
});
it('explains a configured server without notification keys and permits a fresh check',async()=>{
 fixture.service.api.mockResolvedValueOnce({available:false,enabled:false});await render();expect(toggle().disabled).toBe(true);expect(host.textContent).toContain('need a server update');
 await act(async()=>retry().click());expect(toggle().disabled).toBe(false);
});
it('does not let an older failed check overwrite a newer successful check',async()=>{
 let reject!:(error:Error)=>void;fixture.service.api.mockImplementationOnce(()=>new Promise((_resolve,fail)=>{reject=fail;}));await render();expect(toggle().textContent).toBe('Checking…');
 await act(async()=>window.dispatchEvent(new Event('focus')));expect(toggle().disabled).toBe(false);
 await act(async()=>reject(new ChatApiError(404,'Not Found','old request')));expect(toggle().disabled).toBe(false);expect(host.textContent).not.toContain('need a server update');
});
it('keeps an enabled device on after enabling and returning to the app',async()=>{
 let serverEnabled=false,browserSubscription:any=null;
 fixture.service.api.mockImplementation(async(_path,body)=>{
  if(body){serverEnabled=true;return {ok:true};}
  return {...available,enabled:serverEnabled};
 });
 pushManager.getSubscription.mockImplementation(async()=>browserSubscription);
 pushManager.subscribe.mockImplementation(async()=>{browserSubscription=subscription;return subscription;});
 await render();await act(async()=>toggle().click());expect(toggle().getAttribute('aria-checked')).toBe('true');
 await act(async()=>window.dispatchEvent(new Event('focus')));
 expect(toggle().getAttribute('aria-checked')).toBe('true');expect(host.textContent).toContain('Phone notifications are on for this account on this device.');expect(retry()).toBeUndefined();expect(unsubscribe).not.toHaveBeenCalled();expect(permission).toHaveBeenCalledTimes(1);
});
it('shows Check again only after a failed check and never changes the subscription while retrying',async()=>{
 pushManager.getSubscription.mockResolvedValue(subscription);fixture.service.api.mockResolvedValue({...available,enabled:true});
 await render();expect(toggle().getAttribute('aria-checked')).toBe('true');expect(retry()).toBeUndefined();
 fixture.service.api.mockRejectedValueOnce(new TypeError('temporary failure'));
 await act(async()=>window.dispatchEvent(new Event('online')));expect(toggle().getAttribute('aria-checked')).toBe('true');expect(retry()).toBeDefined();
 await act(async()=>retry().click());expect(toggle().getAttribute('aria-checked')).toBe('true');expect(retry()).toBeUndefined();
 expect(fixture.service.api.mock.calls.every(call=>call.length===1&&call[0]==='/push')).toBe(true);
 expect(unsubscribe).not.toHaveBeenCalled();expect(pushManager.subscribe).not.toHaveBeenCalled();expect(permission).not.toHaveBeenCalled();
});
it('explains that permission is granted when this device still needs to be connected',async()=>{
 await render();expect(toggle().getAttribute('aria-checked')).toBe('false');expect(host.textContent).toContain('Your phone allows notifications. Tap Turn on to connect this device to your account.');expect(retry()).toBeUndefined();expect(permission).not.toHaveBeenCalled();
});
