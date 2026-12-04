const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
function site(stubAccess=false){
 const dom=new JSDOM(fs.readFileSync('index.html','utf8'),{url:'http://localhost/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window,ctx=dom.getInternalVMContext();
 w.matchMedia=()=>({matches:true,addEventListener(){}});w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 for(const s of w.document.querySelectorAll('script')){
  if(s.src){const f=s.getAttribute('src').split('?')[0];if(/^https?:/.test(f)||f==='account-entry.js')continue;if(stubAccess&&f==='communication-book.js')vm.runInContext('PW.loadAccess=async()=>{};',ctx);vm.runInContext(fs.readFileSync(f,'utf8'),ctx,{filename:f});}
  else vm.runInContext(s.textContent.includes('PartyWorkspace.init()')?'render();':s.textContent,ctx);
 }
 return {dom,w,run:s=>vm.runInContext(s,ctx)};
}
test('family home shows dated classwork, homework, teacher names and a working LINE add link without editing controls',()=>{
 const h=site();try{
  h.run(`PW.online=true;PW.user={id:'parent',email:'parent@example.org'};PW.familyLinks=[{id:'link',class_id:'starter',seat:1,kind:'parent'}];PW.members=[];ui.mode='family';CommunicationBook.ready=true;
   Portal.family={id:'link',name:'Alice',school:'Lollipop',classId:'Starter 1 D',kind:'parent',points:5,attendance:[],submissions:[],announcements:[],assessments:[],lessons:[],history:[]};
   CommunicationBook.family={entries:[{id:'day1',entry_date:'2026-12-04',classwork:'Read pages 10–11',homework:'Workbook p. 8',homework_due:'2026-12-05',reminders:'Bring crayons',published:true,teacher_name:'Ms. Lin · @teacher405',version:1}],contact:{teacher_name:'Ms. Lin',line_name:'Lollipop School',line_url:'https://lin.ee/Lollipop'},activity:[{teacher_name:'Ms. Lin · @teacher405',action:'published_entry',occurred_at:'2026-12-04T10:00:00Z'},{teacher_name:'Private staff',action:'opened_school',occurred_at:'2026-12-04T09:00:00Z'}]};render();`);
  const panel=h.w.document.querySelector('.book-family');
  assert.match(panel.textContent,/Read pages 10–11/);assert.match(panel.textContent,/Workbook p. 8/);
  assert.match(panel.textContent,/Due 2026-12-05/);assert.match(panel.textContent,/Ms. Lin · @teacher405/);
  assert.equal(panel.querySelector('a').href,'https://lin.ee/Lollipop');assert.ok(panel.querySelector('.book-line-qr svg'));
  assert.equal(h.w.document.querySelector('#communicationEntryForm'),null);assert.equal(h.w.document.querySelector('#communicationContactForm'),null);
  assert.doesNotMatch(panel.textContent,/Private staff/);assert.match(panel.textContent,/Automatic LINE messages will be connected later/);
 }finally{h.w.close();}
});
test('teacher header identifies the signed-in account, and daily entry submission uses its class scope',async()=>{
 const h=site();try{
  h.run(`CLASSES={starter:{names:['Alice'],teacher:'Ms. Lin'}};store.roster=CLASSES;ui.cur='starter';ui.mode='family';PW.online=true;PW.school='school';PW.user={id:'teacher',email:'teacher405@teachers.point-party.invalid'};PW.admin=false;PW.permissionsReady=true;PW.members=[{school_id:'school',user_id:'teacher',status:'approved',class_ids:null,permissions:{activities:true,invite:false}}];PW.familyLinks=[];
   CommunicationBook.ready=true;CommunicationBook.profile={name:'Ms. Lin · @teacher405',display_name:'Ms. Lin'};CommunicationBook.staffKey='school:starter';CommunicationBook.staff={entries:[],contact:{},activity:[]};window.calls=[];PW.rpc=async(name,args)=>{calls.push({name,args});if(name==='pp_class_communication_feed')return {entries:[],contact:{},activity:[]};return {};};render();`);
  assert.match(h.w.document.querySelector('.teacher-session').textContent,/Teacher: Ms. Lin.*teacher405/);
  assert.equal(h.w.document.querySelector('#communicationContactForm'),null);
  h.w.document.querySelector('#bookClasswork').value='Reading pages 10–11';
  h.w.document.querySelector('#bookHomework').value='Workbook page 8';h.w.document.querySelector('#bookPublished').checked=true;
  h.w.document.querySelector('#communicationEntryForm').dispatchEvent(new h.w.Event('submit',{bubbles:true,cancelable:true}));
  await new Promise(resolve=>setImmediate(resolve));
  const call=h.run(`calls.find(c=>c.name==='pp_save_communication_entry')`);
  assert.equal(call.args.p_class,'starter');assert.equal(call.args.p_school,'school');assert.equal(call.args.p_entry.published,true);
  assert.equal(call.args.p_entry.teacher_name,undefined);
 }finally{h.w.close();}
});
test('a family response arriving after sign-out cannot put child records back on the page',async()=>{
 const h=site();try{
  h.run(`PW.online=true;PW.user={id:'parent',email:'parent@example.org'};CommunicationBook.ready=true;Portal.family={id:'link'};window.reply=null;PW.rpc=()=>new Promise(resolve=>reply=resolve);window.pending=CommunicationBook.loadFamily('link');CommunicationBook.clear();PW.authEpoch++;PW.online=false;reply({entries:[{classwork:'Private child data'}]});`);
  await h.run('pending');assert.equal(h.run('CommunicationBook.family'),null);
 }finally{h.w.close();}
});
test('a delayed teacher profile from the previous account cannot replace the active teacher name',async()=>{
 const h=site(true);try{
  h.run(`PW.user={id:'teacher-a'};window.reply=null;PW.rpc=async(name)=>name==='pp_communication_version'?1:new Promise(resolve=>reply=resolve);window.pending=PW.loadAccess();`);
  await new Promise(resolve=>setImmediate(resolve));
  h.run(`PW.authEpoch++;PW.user={id:'teacher-b'};CommunicationBook.profile={name:'Teacher B'};reply({name:'Teacher A'});`);
  await h.run('pending');assert.equal(h.run('CommunicationBook.profile.name'),'Teacher B');
 }finally{h.w.close();}
});
