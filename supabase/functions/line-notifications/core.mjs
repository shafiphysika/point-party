const BASE='https://shafiphysika.github.io/point-party/';
const clip=(value,limit)=>{const s=String(value??'').replace(/\r/g,'');return s.length>limit?s.slice(0,limit-1).replace(/[\uD800-\uDBFF]$/,'')+'…':s;};
export function dailyMessage(p){
 const url=new URL(BASE);url.searchParams.set('child',p.link);url.hash='family';
 return [clip(p.school,120)+' · '+clip(p.class,120),String(p.date),
  'Teacher: '+clip(p.teacher,180),'','📚 Classwork',clip(p.classwork||'See today’s class page.',1400),
  '','✏️ Homework',clip(p.homework||'No homework assigned.',1400),p.due?'Due: '+p.due:'',
  p.reminders?'\n📌 Reminders\n'+clip(p.reminders,700):'',
  '\nYour child’s page (school sign-in required):',url.href].filter(s=>s!=='').join('\n');
}
export async function validSignature(raw,signature,secret){
 if(!signature||!secret)return false;
 try{
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0));
  return await crypto.subtle.verify('HMAC',key,bytes,new TextEncoder().encode(raw));
 }catch{return false;}
}
export function pushResult(response){
 if(response.status===200||(response.status===409&&response.headers.get('x-line-accepted-request-id')))return {status:'accepted',error:''};
 if(response.status===429||response.status>=500)return {status:'pending',error:'LINE_HTTP_'+response.status};
 return {status:'failed',error:'LINE_HTTP_'+response.status};
}
export function linkCode(text){const code=String(text||'').trim().toUpperCase();return /^CG-[A-F0-9]{32}$/.test(code)?code:null;}
async function limitedBody(req){
 const reader=req.body?.getReader();if(!reader)return '';
 const chunks=[];let size=0;
 for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>65536){await reader.cancel();return null;}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
 return new TextDecoder().decode(bytes);
}

export function createHandler({service,caller,request=fetch}){
 const rpc=async(name,args={})=>{const r=await service.rpc(name,args);if(r.error)throw Error('DATABASE_REQUEST_FAILED');return r.data;};
 const reply=(status,body,origin)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json',...(origin?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})}});
 return async function handle(req){
  const origin=req.headers.get('origin'),allowed=origin==='https://shafiphysika.github.io';
  if(req.method==='OPTIONS')return new Response(null,{status:allowed?204:403,headers:allowed?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Vary':'Origin'}:{}});
  if(req.method!=='POST')return reply(405,{error:'METHOD_NOT_ALLOWED'},allowed?origin:null);
  if(origin&&!allowed)return reply(403,{error:'ORIGIN_NOT_ALLOWED'});
  const url=new URL(req.url);
  try{
   const raw=await limitedBody(req);if(raw===null)return reply(413,{error:'REQUEST_TOO_LARGE'},origin);
   if(url.searchParams.has('school')){
    const school=url.searchParams.get('school');if(!/^[a-f0-9-]{36}$/i.test(school))return reply(400,{error:'INVALID_SCHOOL'});
    const credentials=await rpc('pp_line_credentials',{p_school:school});
    if(!credentials||!await validSignature(raw,req.headers.get('x-line-signature'),credentials.secret))return reply(401,{error:'INVALID_SIGNATURE'});
    const body=JSON.parse(raw);if(body.destination!==credentials.bot_id||!Array.isArray(body.events)||body.events.length>100)return reply(400,{error:'INVALID_EVENT'});
    await rpc('pp_line_verify_channel',{p_school:school});
    for(const event of body.events){
     const user=event.source?.userId;
     // Private messages only: never connect a class group or disclose child information there.
     if(event.source?.type!=='user'||!/^U[0-9a-f]{32}$/.test(user||'')||typeof event.webhookEventId!=='string'||event.webhookEventId.length>128)continue;
     if(event.type==='unfollow')await rpc('pp_line_unfollow',{p_school:school,p_user:user,p_event:event.webhookEventId});
     else if(event.type==='message'&&event.message?.type==='text'){
      const code=linkCode(event.message.text);if(!code)continue;
      const connected=await rpc('pp_line_connect',{p_school:school,p_code:code,p_user:user,p_event:event.webhookEventId});
      if(event.replyToken){
       // Reply tokens are single-use. A failed confirmation never rolls back the connection.
       try{await request('https://api.line.me/v2/bot/message/reply',{method:'POST',headers:{Authorization:'Bearer '+credentials.token,'Content-Type':'application/json'},body:JSON.stringify({replyToken:event.replyToken,messages:[{type:'text',text:connected?'Connected to ClassGrove. You will receive the daily class update when the teacher publishes it. You can disconnect from your child’s page.':'This code is expired or already used. Check your child’s page for connection status, or create a new code.'}]}),signal:AbortSignal.timeout(5000)});}catch{/* The parent can check status in the portal. */}
      }
     }
    }
    return reply(200,{ok:true});
   }
   const body=JSON.parse(raw);
   if(body.action==='dispatch'){
    const key=req.headers.get('x-worker-key')||'';
    if(!/^[a-f0-9]{64}$/.test(key)||await rpc('pp_line_worker_authorized',{p_key:key})!==true)return reply(401,{error:'WORKER_AUTH_REQUIRED'});
    const jobs=await rpc('pp_line_claim');let accepted=0,failed=0;
    for(const job of jobs){
     let result;
     if(await rpc('pp_line_delivery_current',{p_id:job.id,p_lease:job.lease})!==true)result={status:'cancelled',error:'ACCESS_REMOVED'};
     else{
      const c=await rpc('pp_line_credentials',{p_school:job.school});
      if(!c)result={status:'failed',error:'CHANNEL_NOT_CONFIGURED'};
      else try{
       const response=await request('https://api.line.me/v2/bot/message/push',{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json','X-Line-Retry-Key':job.id},body:JSON.stringify({to:job.to,messages:[{type:'text',text:dailyMessage(job.payload)}]}),signal:AbortSignal.timeout(5000)});
       result=pushResult(response);
      }catch{result={status:'pending',error:'LINE_NETWORK_ERROR'};}
     }
     await rpc('pp_line_finish',{p_id:job.id,p_lease:job.lease,p_status:result.status,p_error:result.error});
     if(result.status==='accepted')accepted++;else failed++;
    }
    return reply(200,{processed:jobs.length,accepted,other:failed});
   }
   if(body.action==='configure'){
    const authorization=req.headers.get('authorization')||'';
    if(!/^Bearer .+/.test(authorization))return reply(401,{error:'SIGN_IN_REQUIRED'},origin);
    const user=await caller(authorization);
    if(!user)return reply(401,{error:'SIGN_IN_REQUIRED'},origin);
    const admin=await user.rpc('pp_is_admin');if(admin.error||admin.data!==true)return reply(403,{error:'ADMIN_REQUIRED'},origin);
    const ready=await user.rpc('pp_password_ready');if(ready.error||ready.data!==true)return reply(403,{error:'PASSWORD_CHANGE_REQUIRED'},origin);
    const {school,token,secret}=body;
    if(!/^[a-f0-9-]{36}$/i.test(school||'')||typeof token!=='string'||token.length<20||token.length>2000||!(/^[a-fA-F0-9]{32}$/).test(secret||''))return reply(400,{error:'INVALID_CHANNEL_DETAILS'},origin);
    const botResponse=await request('https://api.line.me/v2/bot/info',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(5000)});
    if(!botResponse.ok)return reply(400,{error:'LINE_TOKEN_REJECTED'},origin);
    const bot=await botResponse.json();
    if(!/^U[a-f0-9]{32}$/.test(bot.userId||'')||!/^@[a-zA-Z0-9._-]{1,40}$/.test(bot.basicId||''))return reply(400,{error:'INVALID_LINE_ACCOUNT'},origin);
    await rpc('pp_line_store_channel',{p_school:school,p_bot:bot.userId,p_name:String(bot.displayName||'School LINE').slice(0,120),p_url:'https://line.me/R/ti/p/'+encodeURIComponent(bot.basicId),p_token:token,p_secret:secret});
    return reply(200,{configured:true,name:bot.displayName,webhook:url.origin+url.pathname+'?school='+school},origin);
   }
   return reply(400,{error:'UNKNOWN_ACTION'},origin);
  }catch{return reply(500,{error:'LINE_SERVICE_UNAVAILABLE'},allowed?origin:null);}
 };
}
