const {test}=require('node:test'),assert=require('node:assert/strict');
const core=()=>import('../supabase/functions/line-notifications/core.mjs');
test('LINE message contains the recorded teacher, homework and a child-scoped sign-in link within API limits',async()=>{
 const {dailyMessage}=await core();const text=dailyMessage({school:'Lollipop',class:'Starter 1 D',date:'2026-12-05',teacher:'Ms. Lin · @teacher405',classwork:'Read',homework:'Workbook 8',link:'private-link'});
 assert.match(text,/Ms. Lin · @teacher405/);assert.match(text,/Workbook 8/);assert.match(text,/\?child=private-link#family/);
 assert.ok(dailyMessage({school:'x'.repeat(8000),class:'x'.repeat(8000),teacher:'x'.repeat(8000),classwork:'x'.repeat(8000),homework:'x'.repeat(8000),reminders:'x'.repeat(4000),link:'00000000-0000-0000-0000-000000000001'}).length<5000);
});
test('webhook authentication verifies the unchanged body and rejects a tampered body or invalid signature',async()=>{
 const {validSignature}=await core(),raw='{"events":[]}';const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('secret'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(raw))).toString('base64');
 assert.equal(await validSignature(raw,sig,'secret'),true);assert.equal(await validSignature(raw+' ',sig,'secret'),false);assert.equal(await validSignature(raw,'invalid','secret'),false);
});
test('only documented accepted retries count as accepted; quota and network errors retry without a new key',async()=>{
 const {pushResult}=await core();assert.equal(pushResult(new Response('',{status:200})).status,'accepted');
 assert.equal(pushResult(new Response('',{status:409,headers:{'x-line-accepted-request-id':'accepted'}})).status,'accepted');
 assert.equal(pushResult(new Response('',{status:409})).status,'failed');assert.equal(pushResult(new Response('',{status:429})).status,'pending');assert.equal(pushResult(new Response('',{status:401})).status,'failed');
});
test('public endpoints reject unsigned webhook and unauthenticated worker/configuration requests without sending messages',async()=>{
 const {createHandler}=await core();let sent=0;
 const h=createHandler({service:{rpc:async()=>({data:{secret:'secret'},error:null})},caller:async()=>null,request:async()=>{sent++;throw Error('must not send');}});
 assert.equal((await h(new Request('https://example.org/?school=00000000-0000-0000-0000-000000000001',{method:'POST',body:'{"events":[]}'}))).status,401);
 assert.equal((await h(new Request('https://example.org/',{method:'POST',body:'{"action":"dispatch"}'}))).status,401);
 assert.equal((await h(new Request('https://example.org/',{method:'POST',body:'{"action":"configure"}'}))).status,401);assert.equal(sent,0);
});
test('a signed group-chat link code cannot connect a parent; a private signed message can',async()=>{
 const {createHandler}=await core(),secret='a'.repeat(32),bot='U'+'1'.repeat(32),user='U'+'2'.repeat(32),code='CG-'+'B'.repeat(32);let connected=0;
 const h=createHandler({service:{rpc:async n=>({data:n==='pp_line_credentials'?{secret,bot_id:bot,token:'token'}:n==='pp_line_connect'?(connected++,true):null,error:null})},caller:async()=>null});
 async function event(type){const raw=JSON.stringify({destination:bot,events:[{type:'message',source:{type,userId:user},webhookEventId:'event-'+type,message:{type:'text',text:code}}]});const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(raw))).toString('base64');return h(new Request('https://example.org/?school=00000000-0000-0000-0000-000000000001',{method:'POST',headers:{'x-line-signature':sig},body:raw}));}
 assert.equal((await event('group')).status,200);assert.equal(connected,0);assert.equal((await event('user')).status,200);assert.equal(connected,1);
});
test('worker retries use an identical LINE retry key and payload, and check access before each send',async()=>{
 const {createHandler}=await core(),id='00000000-0000-0000-0000-000000000001',sends=[],finishes=[];let current=true;
 const job={id,lease:'lease',school:'school',to:'U'+'2'.repeat(32),payload:{link:'link',class:'Starter',teacher:'Ms. Lin',homework:'Read'}};
 const h=createHandler({service:{rpc:async(n,a)=>({error:null,data:n==='pp_line_worker_authorized'?true:n==='pp_line_claim'?[job]:n==='pp_line_credentials'?{token:'token'}:n==='pp_line_delivery_current'?current:n==='pp_line_finish'?(finishes.push(a),null):null})},caller:async()=>null,
  request:async(u,o)=>{sends.push(o);return sends.length===1?new Response('',{status:503}):new Response('',{status:409,headers:{'x-line-accepted-request-id':'accepted'}});}});
 const req=()=>new Request('https://example.org/',{method:'POST',headers:{'x-worker-key':'a'.repeat(64)},body:'{"action":"dispatch"}'});
 await h(req());await h(req());assert.equal(sends.length,2);assert.equal(sends[0].headers['X-Line-Retry-Key'],id);assert.equal(sends[1].headers['X-Line-Retry-Key'],id);assert.equal(sends[0].body,sends[1].body);assert.equal(finishes[0].p_status,'pending');assert.equal(finishes[1].p_status,'accepted');
 current=false;await h(req());assert.equal(sends.length,2);assert.equal(finishes[2].p_status,'cancelled');
});
test('a teacher cannot configure a channel, and oversized public requests stop before database or LINE calls',async()=>{
 const {createHandler}=await core();let touched=0;
 const h=createHandler({service:{rpc:async()=>{touched++;throw Error('must not call');}},caller:async()=>({rpc:async()=>({data:false,error:null})}),request:async()=>{touched++;throw Error('must not call');}});
 const r=await h(new Request('https://example.org/',{method:'POST',headers:{Authorization:'Bearer teacher'},body:'{"action":"configure"}'}));assert.equal(r.status,403);
 const large=await h(new Request('https://example.org/',{method:'POST',body:'x'.repeat(65537)}));assert.equal(large.status,413);assert.equal(touched,0);
});
