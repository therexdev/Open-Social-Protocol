import {it,expect} from 'vitest';
import Fastify from 'fastify';
import {registerPushActivity} from './pushActivity.js';
import {IndexerDb} from './db.js';
it('protects the activity bridge and exposes only the requested accounts and cursors',async()=>{
 const app=Fastify(),token='a'.repeat(43),account='1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4';let calls=0;
 registerPushActivity(app,{get:(_sql:string,key:string)=>{calls++;expect(key).toBe(account);return {n:17};}} as any,token);
 const request={method:'POST' as const,url:'/internal/push/activity',payload:{accounts:[account]}};
 expect((await app.inject(request)).statusCode).toBe(401);expect(calls).toBe(0);
 const result=await app.inject({...request,headers:{authorization:`Bearer ${token}`}});expect(result.json()).toEqual({notificationDetailsVersion:1,cursors:[{account,cursor:17}]});expect(result.headers['cache-control']).toBe('no-store');
 expect((await app.inject({...request,headers:{authorization:`Bearer ${token}`},payload:{accounts:Array(101).fill(account)}})).statusCode).toBe(400);await app.close();
});

it('pages every fresh event with its description and in-app target, without leaking event data',async()=>{
 const db=IndexerDb.memory(),app=Fastify(),token='a'.repeat(43),account='1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4',other='1HhrY3YhexZFJuPWiWrTpBnfwjin4tzR3X';
 registerPushActivity(app,db,token);
 try{
  for(let id=1;id<=52;id++)db.run('INSERT INTO notifications VALUES(?,?,?,?,?,?,?,?,?,?,?)',id,account,id===1?'friend_request':id===2?'appreciation':'reply',other,`parent-${id}`,null,JSON.stringify({replyId:`comment-${id}`,value:'50000000',text:'private post body',keyPackageRef:'private key'}),'1000',1,0,id);
  db.run('INSERT INTO notifications VALUES(?,?,?,?,?,?,?,?,?,?,?)',53,other,'reply',account,'other-account-post',null,'{}','1000',1,0,53);
  const request=(payload:any)=>app.inject({method:'POST',url:'/internal/push/activity',headers:{authorization:`Bearer ${token}`},payload});
  const baseline=(await request({accounts:[account]})).json();expect(baseline.cursors).toEqual([{account,cursor:52}]);
  const first=await request({accounts:[account],after:{[account]:0}}),page=first.json().cursors[0];
  expect(page.cursor).toBe(50);expect(page.notifications).toHaveLength(50);
  expect(page.notifications[0]).toMatchObject({id:1,body:'Someone sent you a friend request.',url:`/friends?tab=requests#friend-request-${other}`});
  expect(page.notifications[1]).toMatchObject({id:2,body:'Someone sent you 0.5 OSAT for your post.',url:'/post/parent-2'});
  expect(page.notifications[2]).toMatchObject({id:3,body:'Someone replied to your post.',url:'/post/comment-3'});
  expect(first.body).not.toMatch(/private post body|private key|other-account-post/);
  const second=(await request({accounts:[account],after:{[account]:page.cursor}})).json().cursors[0];expect(second.cursor).toBe(52);expect(second.notifications.map((n:any)=>n.id)).toEqual([51,52]);
  expect((await request({accounts:[account],after:{[other]:0}})).statusCode).toBe(400);
  expect((await request({accounts:[account],after:{[account]:-1}})).statusCode).toBe(400);
  expect((await request({accounts:[account],after:[]})).statusCode).toBe(400);
 }finally{await app.close();db.close();}
});
