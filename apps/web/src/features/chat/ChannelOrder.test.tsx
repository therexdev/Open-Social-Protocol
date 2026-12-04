import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import {Signer} from 'koilib';
import {newChatGroup,newChatChannel,chatDigest} from '@osp/sdk';
import {GroupEditor,type People} from './ChatSettings';
import type {ChatService} from './service';
vi.mock('../../components/Icon',()=>({Icon:()=> <svg/>,Avatar:()=> <span/>}));
it('saves the reordered channel list without changing names, IDs or permissions; cancellation does not save',async()=>{
 const me=Signer.fromSeed('channel-order-owner').getAddress(),group=newChatGroup(me,'Builders',[]);
 group.channels.push(newChatChannel(me,'Design'),newChatChannel(me,'Team'));group.channels[2]!.permissions.view={everyone:false,people:[me],tags:[]};
 const original=structuredClone(group),saveGroup=vi.fn().mockResolvedValue(undefined),service={me:{account:me},adminGroup:async()=>structuredClone(group),saveGroup} as unknown as ChatService;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),people:People={name:()=> 'Owner',friends:[],blocked:[],graph:undefined,loading:false,error:undefined,refresh:async()=>{}};
 // jsdom does not implement the native dialog methods.
 const modal=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
 Object.defineProperties(HTMLDialogElement.prototype,{showModal:{configurable:true,value:()=>{}},close:{configurable:true,value:()=>{}}});
 const button=(label:string)=>[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label)!;
 try{
  await act(async()=>root.render(<GroupEditor group={group} service={service} people={people} blocked={[]} onClose={()=>{}} onSaved={()=>{}}/>));await act(async()=>button('Channels').click());expect(button('Move General up').disabled).toBe(true);expect(button('Move Team down').disabled).toBe(true);
  await act(async()=>button('Move Team up').click());await act(async()=>button('Move Team up').click());expect([...host.querySelectorAll('.chat-channel-setting>strong')].map(n=>n.textContent)).toEqual(['Team','General','Design']);
  await act(async()=>button('Cancel').click());expect(saveGroup).not.toHaveBeenCalled();await act(async()=>button('Save group').click());
  const sent=saveGroup.mock.calls[0]![0];expect(sent.channels.map((c:any)=>c.id)).toEqual([original.channels[2]!.id,original.channels[0]!.id,original.channels[1]!.id]);for(const c of sent.channels)expect(chatDigest(c)).toBe(chatDigest(original.channels.find(o=>o.id===c.id)));expect(group).toEqual(original);
 }finally{await act(async()=>root.unmount());host.remove();for(const [key,descriptor] of [['showModal',modal],['close',close]] as const){if(descriptor)Object.defineProperty(HTMLDialogElement.prototype,key,descriptor);else delete (HTMLDialogElement.prototype as any)[key];}}
});
