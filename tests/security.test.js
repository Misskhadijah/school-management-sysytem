'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createApp}=require('../backend/app');
test('HTTP authentication, CSRF, roles and health boundaries',async t=>{
 const token='a'.repeat(64),csrf='b'.repeat(64),queries=[];let failHealth=false;
 const db={query:async sql=>{queries.push(sql);if(sql==='SELECT 1'){if(failHealth)throw new Error('Database unavailable');return [{ok:1}];}if(sql.startsWith('SELECT u.id'))return [{id:7,name:'Test Staff',username:'staff',email:'staff@example.org',role:'staff',csrf_token:csrf,token_hash:token}];return [];},transaction:async cb=>cb(db)};
 const server=createApp(db).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 const base='http://127.0.0.1:'+server.address().port;const request=(path,options={})=>fetch(base+path,options);const headers={Cookie:'edumanage='+token,'Content-Type':'application/json','X-CSRF-Token':csrf};
 await t.test('anonymous visitors cannot read private records',async()=>{for(const path of ['/api/students','/api/dashboard','/api/settings','/api/photos/test.webp'])assert.equal((await request(path)).status,401);});
 await t.test('cross-origin login is rejected before authentication queries',async()=>{queries.length=0;const r=await request('/api/auth/login',{method:'POST',headers:{Origin:'https://attacker.example','Content-Type':'application/json'},body:'{}'});assert.equal(r.status,403);assert.equal(queries.length,0);});
 await t.test('CSRF rejects missing, mismatched and Unicode tokens',async()=>{for(const value of ['', 'c'.repeat(64),'é'.repeat(64)]){const r=await request('/api/settings',{method:'PUT',headers:{...headers,'X-CSRF-Token':value},body:'{}'});assert.equal(r.status,403);}});
 await t.test('staff cannot write school settings even with a valid session',async()=>{queries.length=0;assert.equal((await request('/api/settings',{method:'PUT',headers,body:'{}'})).status,403);assert.equal(queries.some(q=>/^(INSERT|UPDATE|DELETE)/.test(q)),false);});
 await t.test('health readiness includes database and security headers',async()=>{const r=await request('/api/health');assert.equal(r.status,200);assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.ok(r.headers.get('content-security-policy'));failHealth=true;assert.equal((await request('/api/health')).status,503);failHealth=false;});
 await t.test('unknown authenticated API routes return 404',async()=>{assert.equal((await request('/api/not-a-route',{headers})).status,404);});
});
