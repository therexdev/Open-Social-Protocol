import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import {MobileSettings} from './MobileSettings';
const fixture=vi.hoisted(()=>({service:{me:{account:'alice'},api:vi.fn()},snapshot:{ready:true}}));
vi.mock('../chat/ChatProvider',()=>({useChat:()=>fixture}));
it('requests permission only on a click, registers the active account, and unsubscribes when switched off',async()=>{
 const original=Object.getOwnPropertyDescriptor(navigator,'serviceWorker');
 const permission=vi.fn().mockResolvedValue('granted'),postMessage=vi.fn(),unsubscribe=vi.fn().mockResolvedValue(true);
 const subscription={toJSON:()=>({endpoint:'fixture',keys:{}}),unsubscribe},pushManager={getSubscription:vi.fn().mockResolvedValue(null),subscribe:vi.fn().mockResolvedValue(subscription)};
 const registration={pushManager,active:{postMessage}};
 Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{getRegistration:async()=>registration,ready:Promise.resolve(registration)}});
 vi.stubGlobal('PushManager',class {});vi.stubGlobal('Notification',{permission:'granted',requestPermission:permission});
 fixture.service.api.mockImplementation(async(_path,_body,method)=>method==='DELETE'?{ok:true}:{available:true,enabled:false,publicKey:'AQID'});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<MobileSettings/>));expect(permission).not.toHaveBeenCalled();
  const toggle=host.querySelector<HTMLButtonElement>('[role=switch]')!;expect(toggle.disabled).toBe(false);
  await act(async()=>toggle.click());expect(permission).toHaveBeenCalledTimes(1);expect(fixture.service.api).toHaveBeenCalledWith('/push',subscription.toJSON());expect(postMessage).toHaveBeenCalledWith({type:'PUSH_ACCOUNT',account:'alice'});expect(toggle.getAttribute('aria-checked')).toBe('true');
  pushManager.getSubscription.mockResolvedValue(subscription as any);await act(async()=>toggle.click());expect(unsubscribe).toHaveBeenCalledTimes(1);expect(fixture.service.api).toHaveBeenCalledWith('/push',undefined,'DELETE');expect(postMessage).toHaveBeenCalledWith({type:'PUSH_ACCOUNT',account:null});expect(toggle.getAttribute('aria-checked')).toBe('false');
 }finally{await act(async()=>root.unmount());host.remove();if(original)Object.defineProperty(navigator,'serviceWorker',original);else delete (navigator as any).serviceWorker;vi.unstubAllGlobals();}
});
