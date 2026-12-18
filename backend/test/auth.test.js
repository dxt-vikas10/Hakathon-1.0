import { before,after,it,describe } from 'node:test';
import assert from 'node:assert/strict';
import { getConfig } from '../src/config.js';
import { SwapDatabase } from '../src/db/database.js';
import { createApp } from '../src/server.js';
import { AuthStore } from '../src/auth/store.js';

describe('authentication and service networking',()=>{
  let db,app,base,driverCookie,adminCookie;
  const password='SyntheticTestPass-123!';
  const allowedOrigin='http://127.0.0.1:5173';
  async function post(path,body,cookie,origin=allowedOrigin,verification=true){
    const headers={'Content-Type':'application/json',Origin:origin,...(verification?{'X-SwapNexus-Request':'1'}:{}),...(cookie?{Cookie:cookie}:{})};
    return fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});
  }
  before(async()=>{
    db=new SwapDatabase(':memory:');
    const store=new AuthStore(db.db);
    await store.createUser({username:'test-admin',name:'Test Admin',password},'admin');
    app=createApp({db,config:getConfig({PORT:'0',AUTO_TICK:'false'}),authRequired:true,mlHealth:async()=>({status:200,data:{model_loaded:true}})});
    const bound=await app.start();base=`http://${bound.host}:${bound.port}`;
  });
  after(async()=>{await app.stop();db.close()});
  it('rejects anonymous network access and keeps health public',async()=>{
    assert.equal((await fetch(base+'/network')).status,401);
    assert.equal((await fetch(base+'/health')).status,200);
    assert.equal((await post('/optimization/run',{})).status,401);
    assert.equal((await post('/decisions/review',{})).status,401);
    assert.equal((await post('/intelligence/review',{})).status,401);
    assert.equal((await post('/routing/recommendations',{})).status,401);
  });
  it('prevents role escalation, foreign origins and missing CSRF header',async()=>{
    assert.equal((await post('/auth/signup',{name:'Test',username:'driver1',password,role:'admin'})).status,400);
    assert.equal((await post('/auth/signup',{name:'Test',username:'driver1',password},undefined,'https://foreign.example')).status,403);
    assert.equal((await post('/auth/signup',{name:'Test',username:'driver1',password},undefined,allowedOrigin,false)).status,403);
  });
  it('registers driver and sets cookie; stores only hashed password and token',async()=>{
    const r=await post('/auth/signup',{name:'Test Driver',username:'driver1',password});
    assert.equal(r.status,201);assert.equal((await r.json()).user.role,'driver');
    const set=r.headers.get('set-cookie');assert.match(set,/HttpOnly/);assert.match(set,/SameSite=Strict/);
    driverCookie=set.split(';')[0];
    const row=db.db.prepare('SELECT * FROM auth_users WHERE username=?').get('driver1');
    assert.notEqual(row.password_hash,password);
    assert.equal(row.salt.length,32);
    const session=db.db.prepare('SELECT token_hash FROM auth_sessions WHERE user_id=?').get(row.id);
    assert.notEqual(driverCookie.split('=')[1],session.token_hash);
  });
  it('rejects incorrect password; successful login issues a fresh session',async()=>{
    assert.equal((await post('/auth/login',{username:'driver1',password:'WrongPassword-123'})).status,401);
    const original=driverCookie;
    const r=await post('/auth/login',{username:'driver1',password},driverCookie);
    assert.equal(r.status,200);driverCookie=r.headers.get('set-cookie').split(';')[0];
    assert.notEqual(driverCookie,original);
    assert.equal((await fetch(base+'/auth/me',{headers:{Cookie:original}})).status,401);
  });
  it('enforces role permissions and exposes authenticated service connectivity',async()=>{
    assert.equal((await fetch(base+'/network',{headers:{Cookie:driverCookie}})).status,200);
    assert.equal((await post('/stations/reset',{},driverCookie)).status,403);
    assert.equal((await post('/optimization/run',{},driverCookie)).status,403);
    assert.equal((await post('/decisions/review',{},driverCookie)).status,403);
    assert.equal((await post('/intelligence/review',{},driverCookie)).status,403);
    assert.equal((await post('/routing/recommendations',{},driverCookie,allowedOrigin,false)).status,403);
    assert.equal((await post('/routing/recommendations',{},driverCookie)).status,400);
    assert.equal((await post('/routing/other',{},driverCookie)).status,403);
    assert.equal((await fetch(base+'/events',{headers:{Cookie:driverCookie}})).status,403);
    const r=await fetch(base+'/service-status',{headers:{Cookie:driverCookie}});
    assert.equal(r.status,200);const data=await r.json();assert.equal(data.ml,'connected');assert.equal(data.sqlite,'connected');assert.equal(data.stations,10);
    assert.equal(data.authRequired,true);
  });
  it('allows admin reset with verification and disallows missing header',async()=>{
    const r=await post('/auth/login',{username:'test-admin',password});
    assert.equal(r.status,200);adminCookie=r.headers.get('set-cookie').split(';')[0];
    assert.equal((await post('/stations/reset',{},adminCookie,allowedOrigin,false)).status,403);
    assert.equal((await post('/stations/reset',{},adminCookie)).status,200);
    assert.equal((await post('/optimization/run',{maxTransfers:-1},adminCookie,allowedOrigin,false)).status,403);
    assert.equal((await post('/optimization/run',{maxTransfers:-1},adminCookie)).status,400);
  });
  it('logout revokes session and clears cookie',async()=>{
    const r=await post('/auth/logout',{},driverCookie);assert.equal(r.status,200);
    assert.match(r.headers.get('set-cookie'),/Max-Age=0/);
    assert.equal((await fetch(base+'/network',{headers:{Cookie:driverCookie}})).status,401);
  });
  it('expires session tokens',()=>{
    let now=Date.now();
    const store=new AuthStore(db.db,{now:()=>now});
    const id=db.db.prepare('SELECT id FROM auth_users WHERE username=?').get('driver1').id;
    const token=store.createSession(id);assert.equal(store.getUser(token).role,'driver');
    now+=8*60*60*1000;assert.equal(store.getUser(token),null);
  });
});

it('operator is limited to explicit station and simulation operations', async()=>{
  const {allowedRole}=await import('../src/auth/api.js');
  const operator={role:'operator'};
  assert.equal(allowedRole(operator,'PATCH','/stations/S01'),true);
  assert.equal(allowedRole(operator,'POST','/stations/S01/swap'),true);
  assert.equal(allowedRole(operator,'POST','/simulation/run'),true);
  assert.equal(allowedRole(operator,'POST','/optimization/run'),true);
  assert.equal(allowedRole(operator,'POST','/decisions/review'),true);
  assert.equal(allowedRole(operator,'POST','/decisions/other'),false);
  for(const role of ['operator','driver']){
    for(const path of ['/routing/recommendations','/routing/alternatives','/routing/reroute']) assert.equal(allowedRole({role},'POST',path),true);
    assert.equal(allowedRole({role},'POST','/routing/other'),false);
  }
  assert.equal(allowedRole(operator,'POST','/optimization/other'),false);
  assert.equal(allowedRole(operator,'POST','/stations/reset'),false);
  assert.equal(allowedRole(operator,'POST','/future-sensitive-endpoint'),false);
});
