/* LINE opt-in belongs to a private parent link. Secrets and recipients stay server-side. */
(()=>{
 const W=PartyWorkspace,P=Portal;
 const line=window.LineUpdates={ready:false,parents:new Map(),configs:new Map(),loading:new Set(),code:null};
 const endpoint=()=>POINT_PARTY_CONFIG.supabaseUrl+'/functions/v1/line-notifications';
 const errorText=e=>/PLEASE_WAIT_30_SECONDS/.test(e?.message)?'Please wait 30 seconds before creating another code.':/LINE_NOT_READY/.test(e?.message)?'The school has not enabled LINE updates yet.':/PARENT_LINK_REQUIRED/.test(e?.message)?'Sign in with the parent account linked to this child.':'LINE setup could not complete. Refresh and try again, or contact your school administrator.';
 const validLink=url=>CommunicationCore.lineUrl(url);
 function parentPanel(){
  const f=P.family;if(!f||f.kind!=='parent')return;
  const rail=view.querySelector('.journal-rail');if(!rail)return;
  let panel=rail.querySelector('#lineParentPanel');if(!panel){panel=document.createElement('section');panel.id='lineParentPanel';panel.className='line-connect';rail.append(panel);}
  const state=line.parents.get(f.id),code=line.code?.link===f.id?line.code.value:null;
  panel.innerHTML=`<h3>💚 Connect LINE updates</h3>${!line.ready?'<p>Your school is preparing automatic LINE updates.</p>':!state?'<p role="status">Checking your connection…</p>':state.error?'<p role="status">'+esc(state.error)+'</p>':!state.ready?'<p>Your school has not enabled LINE updates yet. Daily classwork and homework are available here.</p>':state.connected?'<p><b>Connected for this child.</b> When your teacher publishes the daily book, you can receive classwork, homework, the teacher name, and a sign-in link here.</p><button type="button" class="btn" data-line="disconnect">Disconnect LINE updates</button>':`<p>Receive the daily class update privately from ${esc(state.name||'your school')}.</p>${validLink(state.add_url)?`<a class="btn go" href="${esc(validLink(state.add_url))}" target="_blank" rel="noopener noreferrer">Add school on LINE ↗</a>`:''}${code?`<p>Send this one-time code in a <b>private chat</b> with the school LINE account. It expires in 15 minutes. Keep it private.</p><code class="line-code">${esc(code)}</code><button type="button" class="btn" data-line="copy-code">Copy code</button>`:`<form id="lineParentConsent"><label class="portal-check"><input type="checkbox" required> I want this child’s classwork and homework sent to my LINE account. I can disconnect at any time.</label><button type="submit" class="btn">Create my connection code</button></form>`}`}<button type="button" class="btn ghost" data-line="parent-refresh">Refresh connection</button><p class="line-message" role="status"></p>`;
  if(line.ready&&!state)loadParent();
 }
 async function loadParent(force=false){
  const f=P.family;if(!line.ready||f?.kind!=='parent')return;
  const id=f.id,epoch=W.authEpoch,key='parent:'+epoch+':'+id;
  if(line.loading.has(key)||!force&&line.parents.has(id))return;
  line.loading.add(key);
  try{const data=await W.rpc('pp_line_parent_status',{p_link:id});if(epoch===W.authEpoch&&P.family?.id===id){line.parents.set(id,data);if(data.connected)line.code=null;}}
  catch(error){if(epoch===W.authEpoch&&P.family?.id===id)line.parents.set(id,{error:errorText(error)});}
  finally{line.loading.delete(key);if(epoch===W.authEpoch&&ui.mode==='family')parentPanel();}
 }
 function adminPanel(){
  if(!W.admin||!W.online||!line.ready||ui.mode!=='account')return;
  let panel=view.querySelector('#lineAdminPanel');if(!panel){panel=document.createElement('section');panel.id='lineAdminPanel';panel.className='panel';view.append(panel);}
  const school=panel.querySelector('#lineSchool')?.value||W.school||W.schools[0]?.id;
  if(!school){panel.innerHTML='<h2>LINE daily updates</h2><p>Create a school before connecting its LINE Official Account.</p>';return;}
  const c=line.configs.get(school);
  panel.innerHTML=`<h2>LINE daily updates</h2><p>One school LINE Official Account per school. Parents connect individually; publishing the daily book queues one private update per connected parent.</p><label for="lineSchool">School</label><select id="lineSchool">${W.schools.map(s=>`<option value="${esc(s.id)}" ${s.id===school?'selected':''}>${esc(s.name)}</option>`).join('')}</select><p role="status">${c?.error?esc(c.error):!c?'Loading LINE settings…':!c.configured?'Not connected yet.':esc(c.name)+' · '+(c.verified?'Webhook verified':'Webhook verification needed')+' · '+(c.enabled?'Sending enabled':'Sending paused')}</p>${c?.configured?`<p>${Number(c.parents)||0} connected parent links · ${Number(c.pending)||0} queued · ${Number(c.accepted)||0} accepted by LINE · ${Number(c.failed)||0} failed</p><p class="note">LINE acceptance does not confirm delivery to a phone. The school’s LINE plan and message allowance apply.</p><label for="lineWebhook">Webhook URL for LINE Developers</label><input id="lineWebhook" readonly value="${esc(endpoint()+'?school='+school)}"><p>Paste this URL into the channel’s Messaging API settings, select Verify, then enable Use webhook. Only enable sending after verification succeeds.</p><button type="button" class="btn" data-line="enable" ${!c.verified?'disabled':''}>${c.enabled?'Pause automatic updates':'Enable automatic updates'}</button>`:''}<button type="button" class="btn" data-line="admin-refresh">Refresh status</button><details><summary>${c?.configured?'Replace channel credentials':'Connect the school LINE Official Account'}</summary><p>Enable Messaging API for the school’s LINE Official Account first. Enter the channel access token and channel secret here; they are encrypted on the school service and are never shown again.</p><form id="lineChannelForm" class="portal-form"><label for="lineToken">Channel access token</label><input id="lineToken" type="password" autocomplete="off" required minlength="20" maxlength="2000"><label for="lineSecret">Channel secret</label><input id="lineSecret" type="password" autocomplete="off" required pattern="[a-fA-F0-9]{32}" maxlength="32"><button type="submit" class="btn go">Save secure connection</button><p class="line-message" role="status"></p></form></details><p class="line-message" role="status"></p>`;
  if(!c)loadConfig(school);
 }
 async function loadConfig(school,force=false){
  const epoch=W.authEpoch,key='school:'+epoch+':'+school;
  if(!line.ready||!W.admin||line.loading.has(key)||!force&&line.configs.has(school))return;
  line.loading.add(key);
  try{const c=await W.rpc('pp_line_config',{p_school:school});if(epoch===W.authEpoch)line.configs.set(school,c);}
  catch(error){if(epoch===W.authEpoch)line.configs.set(school,{error:errorText(error)});}
  finally{line.loading.delete(key);if(epoch===W.authEpoch)adminPanel();}
 }
 const access=W.loadAccess;W.loadAccess=async function(){const epoch=this.authEpoch;await access.call(this);if(epoch!==this.authEpoch)return;line.ready=false;try{const ready=await this.rpc('pp_line_version')===1;if(epoch===this.authEpoch)line.ready=ready;}catch(error){if(!this.missingSetup(error))throw error;}};
 const leave=W.leaveOnline;W.leaveOnline=function(){line.ready=false;line.parents.clear();line.configs.clear();line.loading.clear();line.code=null;return leave.call(this);};
 const family=RENDER.family;RENDER.family=function(){family();parentPanel();};
 const account=RENDER.account;RENDER.account=function(){account();adminPanel();};
 // This identifier only chooses among links already authorized to the signed-in parent.
 const open=W.openVerifiedSession;W.openVerifiedSession=async function(epoch){await open.call(this,epoch);if(epoch!==this.authEpoch||!this.accountReady)return;const id=new URLSearchParams(location.search).get('child');if(id&&this.familyLinks.some(f=>f.id===id)){ui.mode='family';await P.loadFamily(id);render();}};
 document.addEventListener('change',e=>{if(e.target.id==='lineSchool')adminPanel();});
 document.addEventListener('submit',async e=>{
  if(!['lineParentConsent','lineChannelForm'].includes(e.target.id))return;
  e.preventDefault();const form=e.target,button=form.querySelector('[type=submit]');button.disabled=true;
  const epoch=W.authEpoch,link=P.family?.id,school=$('#lineSchool')?.value;
  try{
   if(form.id==='lineParentConsent'){
    if(P.family?.kind!=='parent'||!form.reportValidity())return;
    const code=await W.rpc('pp_line_begin_link',{p_link:link});if(epoch!==W.authEpoch||P.family?.id!==link)return;
    line.code={link,value:code.code};parentPanel();
   }else{
    if(!W.admin||!form.reportValidity())return;
    const {data,error}=await W.client.functions.invoke('line-notifications',{body:{action:'configure',school,token:$('#lineToken').value.trim(),secret:$('#lineSecret').value.trim()}});
    // Clear credentials immediately, including on errors. They never enter local/session storage.
    form.reset();if(epoch!==W.authEpoch)return;
    if(error||!data?.configured)throw Error('LINE_CONFIGURATION_FAILED');
    await loadConfig(school,true);
   }
  }catch(error){if(epoch===W.authEpoch){const target=form.querySelector('.line-message')||form.closest('section').querySelector('.line-message');if(target)target.textContent=errorText(error);}}
  finally{if(form.id==='lineChannelForm')form.reset();button.disabled=false;}
 });
 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-line]');if(!b||!W.online)return;
  const epoch=W.authEpoch,action=b.dataset.line,link=P.family?.id,school=$('#lineSchool')?.value;
  b.disabled=true;
  try{
   if(action==='parent-refresh')await loadParent(true);
   if(action==='disconnect'){await W.rpc('pp_line_disconnect',{p_link:link});if(epoch===W.authEpoch&&P.family?.id===link){line.code=null;await loadParent(true);}}
   if(action==='copy-code'&&line.code?.link===link){await navigator.clipboard.writeText(line.code.value);b.closest('section').querySelector('.line-message').textContent='Connection code copied. Send it privately to the school LINE account.';}
   if(action==='admin-refresh'&&W.admin)await loadConfig(school,true);
   if(action==='enable'&&W.admin){await W.rpc('pp_line_set_enabled',{p_school:school,p_enabled:!line.configs.get(school)?.enabled});if(epoch===W.authEpoch)await loadConfig(school,true);}
  }catch(error){if(epoch===W.authEpoch){const target=b.closest('section')?.querySelector('.line-message');if(target)target.textContent=errorText(error);}}
  finally{b.disabled=false;}
 });
})();
