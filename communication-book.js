/* Daily communication book. Family projection, permissions and attribution are server-enforced. */
(()=>{
 const W=PartyWorkspace,P=Portal,Core=CommunicationCore;
 const book=window.CommunicationBook={
  ready:false,profile:null,staff:null,family:null,staffKey:'',loading:false,error:'',edit:null,familyDate:'',generation:0,
  isTeacher(){return W.online&&(W.admin||W.members.some(m=>m.user_id===W.user?.id&&m.status==='approved'));},
  accountName(){return this.profile?.name||W.user?.user_metadata?.username||String(W.user?.email||'').replace('@teachers.point-party.invalid','');},
  clear(){this.staff=null;this.family=null;this.staffKey='';this.edit=null;this.error='';this.loading=false;this.familyDate='';this.generation++;},
  async loadStaff(force=false){
   if(!this.ready||!W.school||!ui.cur||!this.isTeacher())return;
   const key=W.school+':'+ui.cur,epoch=W.authEpoch,generation=this.generation;
   if(this.loading||(!force&&key===this.staffKey))return;
   this.staffKey=key;this.loading=true;this.staff=null;this.error='';
   try{const data=await W.rpc('pp_class_communication_feed',{p_school:W.school,p_class:ui.cur});if(epoch!==W.authEpoch||generation!==this.generation||key!==W.school+':'+ui.cur)return;this.staff=data;}
   catch(error){if(epoch===W.authEpoch&&generation===this.generation)this.error=PortalCore.authError(error);}
   finally{if(epoch===W.authEpoch&&generation===this.generation){this.loading=false;if(['family','dashboard'].includes(ui.mode))RENDER[ui.mode]();}}
  },
  async loadFamily(id){
   const generation=++this.generation,epoch=W.authEpoch;this.family=null;this.familyDate='';
   if(!this.ready)return;
   try{const data=await W.rpc('pp_family_communication',{p_link:id});if(generation!==this.generation||epoch!==W.authEpoch||P.family?.id!==id)return;this.family=data;this.error='';}
   catch(error){if(generation===this.generation)this.error=PortalCore.authError(error);}
   if(ui.mode==='family')RENDER.family();
  },
  stamp(entry){
   return `<p class="book-author">${entry.published?'Published':'Draft'} · Updated by <b>${esc(entry.teacher_name||'Teacher name unavailable')}</b>${entry.updated_at?' · '+esc(new Date(entry.updated_at).toLocaleString()):''}${entry.created_teacher_name&&entry.created_teacher_name!==entry.teacher_name?'<br>Originally prepared by '+esc(entry.created_teacher_name):''}</p>`;
  },
  entryCard(raw,staff=false,index=0){
   const e=Core.cleanEntry(raw);
   return `<details class="book-entry" ${index===0?'open':''}><summary><b>${esc(e.entry_date)}</b> · ${esc(e.level||'Daily communication book')}${staff?' · '+(e.published?'Published':'Draft'):''}</summary>${this.stamp(e)}${e.textbook?'<p><b>Textbook:</b> '+esc(e.textbook)+'</p>':''}<div class="book-columns"><section><h3>📚 Classwork / 上課進度</h3><p class="portal-text">${esc(e.classwork||'No classwork recorded.')}</p></section><section><h3>✏️ Homework / 家庭作業</h3><p class="portal-text">${esc(e.homework||'No homework assigned.')}</p>${e.homework_due?'<p class="book-due">Due '+esc(e.homework_due)+'</p>':''}</section><section><h3>📌 Notes & events / 備註</h3><p class="portal-text">${esc(e.reminders||'No additional reminders.')}</p></section></div>${staff&&W.can('activities')?`<button class="btn" data-book="edit" data-id="${esc(e.id)}">Edit this day</button>`:''}</details>`;
  },
  lineCard(contact={}){
   const url=Core.lineUrl(contact.line_url);
   return `<section class="book-line"><div><h3>💬 School LINE information</h3>${url?`<p>${esc(contact.line_name||'School LINE contact')}</p><a class="btn go" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Add school on LINE ↗</a><p class="note">Open the link or scan the QR code in LINE to add the account or join the class group.</p>`:'<p>Your school has not added a LINE contact for this class yet. Ask your teacher for the correct account or group.</p>'}<p class="note">Daily updates are available here. Parents can connect private LINE updates from their child’s page.</p></div>${url?`<div class="book-line-qr">${qrSvg(url)}</div>`:''}</section>`;
  },
  activity(rows=[],staff=false){
   const labels={opened_school:'Opened the school workspace',updated_class:'Updated class records',published_entry:'Published the daily communication book',saved_draft:'Saved a private draft',updated_contacts:'Updated class contact information',reviewed_work:'Reviewed submitted work'};
   const visible=rows.filter(a=>staff||['published_entry','updated_contacts','updated_class'].includes(a.action));
   return `<details class="book-activity"><summary>${staff?'Teacher access & activity':'Teacher updates'}</summary>${visible.map(a=>`<p><b>${esc(a.teacher_name)}</b> · ${esc(labels[a.action]||'Updated class information')}<br><small>${esc(new Date(a.occurred_at).toLocaleString())}</small></p>`).join('')||'<p>No recorded teacher updates yet.</p>'}</details>`;
  },
  familyPanel(){
   const data=this.family,contact=data?.contact||{},f=P.family;
   if(!f)return '';
   const entries=(data?.entries||[]).filter(e=>!this.familyDate||e.entry_date===this.familyDate);
   return `<section class="panel book-family ${f.kind==='student'?'book-student':''}" aria-label="Daily communication book"><header class="journal-welcome"><div><small>HOME & SCHOOL, TOGETHER</small><h2>${f.kind==='student'?'My learning journal':'Daily Communication Book'} / 聯絡簿</h2><p><b>${esc(f.name)}</b> · ${esc(f.school)} · Class ${esc(f.classId)}</p><p>What we learned, a little practice, and a note for home.</p></div><span class="journal-friend" aria-hidden="true">🌱<span>✦</span></span></header><div class="journal-layout"><div class="journal-pages"><p class="note">Check what to write in your paper communication book.</p>${!this.ready?'<p class="account-status">The daily communication book is awaiting school service setup. Existing lessons and homework remain below.</p>':data?`<label for="bookFamilyDate">Choose a class date</label><select id="bookFamilyDate"><option value="">All published dates, newest first</option>${data.entries.map(e=>`<option value="${esc(e.entry_date)}" ${this.familyDate===e.entry_date?'selected':''}>${esc(e.entry_date)}</option>`).join('')}</select>${entries.map((e,i)=>this.entryCard(e,false,i)).join('')||'<p class="journal-empty">Your next little discovery is on its way. Your teacher’s published daily entries will appear here. Check lessons and assignments below.</p>'}`:`<p role="status">${esc(this.error||'Loading the daily communication book…')}</p>`}</div><aside class="journal-rail" aria-label="Class details and school contact"><section class="journal-class"><span class="journal-label">OUR CLASSROOM</span><h3>${esc(f.classId)}</h3>${contact.teacher_name?'<p><b>Class teacher:</b> '+esc(contact.teacher_name)+'</p>':''}${contact.textbook?'<p><b>Textbook:</b> '+esc(contact.textbook)+'</p>':''}<p>Small steps. Bright discoveries.</p></section>${this.lineCard(contact)}${this.activity(data?.activity)}</aside></div></section>`;
  },
  entryForm(){
   const e=this.staff?.entries.find(e=>e.id===this.edit)||{entry_date:P.today(),level:String(ui.cur),textbook:this.staff?.contact?.textbook||''};
   return `<form id="communicationEntryForm" class="portal-form"><h3>${this.edit?'Edit daily entry':'Prepare today’s communication book'}</h3><div class="portal-columns"><div><label for="bookDate">Class date</label><input id="bookDate" type="date" required value="${esc(e.entry_date)}"></div><div><label for="bookLevel">Level / class</label><input id="bookLevel" maxlength="120" value="${esc(e.level||'')}"></div></div><label for="bookTextbook">Textbook</label><input id="bookTextbook" maxlength="120" value="${esc(e.textbook||'')}"><label for="bookClasswork">Classwork / 上課進度</label><textarea id="bookClasswork" maxlength="8000" rows="3" placeholder="Lessons, pages and activities covered">${esc(e.classwork||'')}</textarea><label for="bookHomework">Homework / 家庭作業</label><textarea id="bookHomework" maxlength="8000" rows="3" placeholder="Tasks, pages and practice instructions">${esc(e.homework||'')}</textarea><label for="bookDue">Homework due date (optional)</label><input id="bookDue" type="date" value="${esc(e.homework_due||'')}"><label for="bookReminders">Notes & events / 備註</label><textarea id="bookReminders" maxlength="4000" rows="2">${esc(e.reminders||'')}</textarea><label class="portal-check"><input id="bookPublished" type="checkbox" ${e.published?'checked':''}> Publish for this class’s linked parents and students</label><p class="note">Drafts stay private. Your signed-in teacher name is recorded automatically. When school LINE updates are enabled, the first published entry is sent to connected parents. Later edits update the page without sending the same daily message again.</p><div class="form"><button class="btn go" type="submit">Save daily entry</button>${this.edit?'<button class="btn" type="button" data-book="cancel">Cancel edit</button>':''}</div><p class="book-message" role="status"></p></form>`;
  },
  contactForm(){
   const c=this.staff?.contact||{};
   return `<details><summary>Class teacher, textbook & LINE contact</summary><p>Use the official school account or an approved class group link. No passwords or channel tokens are needed here.</p><form id="communicationContactForm" class="portal-form"><label for="bookTeacher">Class teacher name</label><input id="bookTeacher" maxlength="120" value="${esc(c.teacher_name||CLASSES[ui.cur]?.teacher||'')}"><label for="bookClassTextbook">Class textbook</label><input id="bookClassTextbook" maxlength="120" value="${esc(c.textbook||'')}"><label for="bookLineName">LINE account or group name</label><input id="bookLineName" maxlength="120" value="${esc(c.line_name||'')}"><label for="bookLineUrl">LINE add-friend or group link</label><input id="bookLineUrl" type="url" maxlength="2000" placeholder="https://lin.ee/…" value="${esc(c.line_url||'')}"><button class="btn" type="submit">Save class contact</button><p class="book-message" role="status"></p></form></details>`;
  },
  staffPanel(){
   if(!this.isTeacher()||!W.school||!ui.cur)return '';
   if(!this.ready)return '<section class="panel"><h2>Daily communication book</h2><p>This tool is awaiting the communication-book database update. Your current lessons, grades and family accounts remain available.</p></section>';
   if(this.staffKey!==W.school+':'+ui.cur){this.loadStaff();return '<section class="panel"><h2>Daily communication book</h2><p role="status">Loading class information…</p></section>';}
   return `<section class="panel book-teacher"><h2>Daily Communication Book · Class ${esc(ui.cur)}</h2><p>Signed in as <b>${esc(this.accountName())}</b>. Published entries are visible to this class’s linked families.</p><button class="btn" data-book="refresh" ${this.loading?'disabled':''}>Refresh daily book</button><p role="status">${esc(this.error|| (this.loading?'Loading…':''))}</p>${this.staff?`${W.can('activities')?this.entryForm():'<p>Ask your administrator for activities permission to publish daily entries.</p>'}${W.can('invite')?this.contactForm():''}${this.lineCard(this.staff.contact)}${this.staff.entries.map((e,i)=>this.entryCard(e,true,i)).join('')}${this.activity(this.staff.activity,true)}`:''}</section>`;
  }
 };
 const loadAccess=W.loadAccess;
 W.loadAccess=async function(){
  await loadAccess.call(this);book.ready=false;book.profile=null;
  const epoch=this.authEpoch,actor=this.user?.id,current=()=>epoch===this.authEpoch&&actor===this.user?.id;
  try{const ready=await this.rpc('pp_communication_version')===1;if(!current())return;book.ready=ready;if(ready){const profile=await this.rpc('pp_teacher_session');if(current())book.profile=profile;}}
  catch(error){if(!this.missingSetup(error))throw error;}
 };
 const bar=W.renderBar;W.renderBar=function(){bar.call(this);if(book.isTeacher()){const name=document.createElement('span');name.className='teacher-session';name.textContent=(this.admin?'Admin: ':'Teacher: ')+book.accountName();$('#schoolbar').append(name);}};
 const leave=W.leaveOnline;W.leaveOnline=function(){book.clear();book.profile=null;book.ready=false;return leave.call(this);};
 const apply=W.applyStore;W.applyStore=function(next){book.clear();return apply.call(this,next);};
 const switchSchool=W.switchOnline;
 W.switchOnline=async function(id){const epoch=this.authEpoch;await switchSchool.call(this,id);if(epoch===this.authEpoch&&this.school===id&&book.ready&&book.isTeacher())try{await this.rpc('pp_record_teacher_visit',{p_school:id});}catch{toast('The school opened, but the access log could not be recorded.');}};
 const familyLoad=P.loadFamily;P.loadFamily=async function(id){book.family=null;await familyLoad.call(this,id);if(this.family?.id===id)await book.loadFamily(id);};
 const clearFamily=P.clearFamily;P.clearFamily=function(){book.family=null;book.familyDate='';book.generation++;return clearFamily.call(this);};
 const familyRender=RENDER.family;RENDER.family=function(){familyRender();view.insertAdjacentHTML('afterbegin',P.family?book.familyPanel():book.staffPanel());};
 const dashboard=RENDER.dashboard;RENDER.dashboard=function(){dashboard();const anchor=view.querySelector('.portal-stats');if(anchor)anchor.insertAdjacentHTML('afterend',book.staffPanel());else view.insertAdjacentHTML('beforeend',book.staffPanel());};
 const account=RENDER.account;RENDER.account=function(){
  account();if(!book.isTeacher())return;
  const panel=document.createElement('section');panel.className='panel';
  panel.innerHTML=`<h2>Your teacher identity</h2><p>Signed in as <b>${esc(book.accountName())}</b>. The account identifier remains alongside your name in published updates and activity records.</p>${book.ready?`<form id="teacherDisplayNameForm" class="portal-form"><label for="teacherDisplayName">Name shown to families</label><input id="teacherDisplayName" required maxlength="80" value="${esc(book.profile?.display_name||'')}"><button class="btn" type="submit">Save my teacher name</button><p class="book-message" role="status"></p></form>`:'<p>Display-name editing and server activity records are awaiting the communication-book database update.</p>'}`;view.append(panel);
 };
 const message=error=>/CONFLICT|23505/.test(error?.message+' '+error?.code)?'This day was already saved or changed by another teacher. Refresh the book, then edit its existing entry.':/INVALID_LINE/.test(error?.message)?'Use a valid https://lin.ee/ or https://line.me/ school or class link.':PortalCore.authError(error);
 document.addEventListener('click',e=>{
  const b=e.target.closest('[data-book]');if(!b)return;
  if(!book.isTeacher()||!W.school)return;
  if(b.dataset.book==='edit'){if(!W.can('activities'))return;book.edit=b.dataset.id;RENDER[ui.mode]();$('#bookDate')?.focus();}
  if(b.dataset.book==='cancel'){book.edit=null;RENDER[ui.mode]();}
  if(b.dataset.book==='refresh'){book.edit=null;book.loadStaff(true);}
 });
 document.addEventListener('change',e=>{if(e.target.id==='bookFamilyDate'){book.familyDate=e.target.value;RENDER.family();}});
 document.addEventListener('submit',async e=>{
  const form=e.target;if(!['communicationEntryForm','communicationContactForm','teacherDisplayNameForm'].includes(form.id))return;
  e.preventDefault();const button=form.querySelector('[type=submit]'),status=form.querySelector('.book-message');button.disabled=true;
  const school=W.school,classId=ui.cur,epoch=W.authEpoch;
  try{
   if(!book.isTeacher()||!book.ready)throw new Error('TEACHER_REQUIRED');
   if(form.id==='teacherDisplayNameForm'){
    const profile=await W.rpc('pp_set_teacher_name',{p_name:$('#teacherDisplayName').value.trim()});if(epoch!==W.authEpoch)return;book.profile=profile;W.renderBar();status.textContent='Teacher name saved. Future updates will use this name.';return;
   }
   if(!school||W.busy||W.blocked||!W.can(form.id==='communicationEntryForm'?'activities':'invite'))throw new Error('PERMISSION_ACTIVITIES_REQUIRED');
   if(form.id==='communicationEntryForm'){
    const old=book.staff?.entries.find(e=>e.id===book.edit),entry={id:old?.id||crypto.randomUUID(),entry_date:$('#bookDate').value,level:$('#bookLevel').value,textbook:$('#bookTextbook').value,classwork:$('#bookClasswork').value.trim(),homework:$('#bookHomework').value.trim(),homework_due:$('#bookDue').value,reminders:$('#bookReminders').value,published:$('#bookPublished').checked};
    if(!entry.classwork&&!entry.homework){status.textContent='Add classwork or homework before saving.';return;}
    await W.rpc('pp_save_communication_entry',{p_school:school,p_class:classId,p_entry:entry,p_version:old?.version||0});
   }else{
    const url=$('#bookLineUrl').value.trim();if(url&&!Core.lineUrl(url)){status.textContent='Use a valid HTTPS LINE account or group link.';return;}
    await W.rpc('pp_save_class_contact',{p_school:school,p_class:classId,p_contact:{teacher_name:$('#bookTeacher').value,textbook:$('#bookClassTextbook').value,line_name:$('#bookLineName').value,line_url:Core.lineUrl(url)},p_version:book.staff?.contact?.version||0});
   }
   if(epoch!==W.authEpoch||school!==W.school||classId!==ui.cur)return;
   book.edit=null;await book.loadStaff(true);toast('Class information saved.');
  }catch(error){if(epoch===W.authEpoch)status.textContent=message(error);}finally{button.disabled=false;}
 });
})();
