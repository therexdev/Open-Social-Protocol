import {it,expect} from 'vitest';
import Fastify from 'fastify';
import {registerPushActivity} from './pushActivity.js';
it('protects the activity bridge and exposes only the requested accounts and cursors',async()=>{
 const app=Fastify(),token='a'.repeat(43),account='1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4';let calls=0;
 registerPushActivity(app,{get:(_sql:string,key:string)=>{calls++;expect(key).toBe(account);return {n:17};}} as any,token);
 const request={method:'POST' as const,url:'/internal/push/activity',payload:{accounts:[account]}};
 expect((await app.inject(request)).statusCode).toBe(401);expect(calls).toBe(0);
 const result=await app.inject({...request,headers:{authorization:`Bearer ${token}`}});expect(result.json()).toEqual({cursors:[{account,cursor:17}]});expect(result.headers['cache-control']).toBe('no-store');
 expect((await app.inject({...request,headers:{authorization:`Bearer ${token}`},payload:{accounts:Array(101).fill(account)}})).statusCode).toBe(400);await app.close();
});
