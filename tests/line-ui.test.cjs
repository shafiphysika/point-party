const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
function site(){
 const dom=new JSDOM(fs.readFileSync('index.html','utf8'),{url:'https://shafiphysika.github.io/point-party/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window,ctx=dom.getInternalVMContext();
 w.matchMedia=()=>({matches:true,addEventListener(){}});w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 for(const s of w.document.querySelectorAll('script')){
  if(s.src){const f=s.getAttribute('src').split('?')[0];if(/^https?:/.test(f)||f==='account-entry.js')continue;vm.runInContext(fs.readFileSync(f,'utf8'),ctx,{filename:f});}
  else vm.runInContext(s.textContent.includes('PartyWorkspace.init()')?'render();':s.textContent,ctx);
 }
 return {w,run:s=>vm.runInContext(s,ctx)};
}
const parentFixture=`PW.online=true;PW.user={id:'parent',email:'parent@example.org'};PW.familyLinks=[{id:'link',class_id:'starter',seat:1,kind:'parent'}];PW.members=[];ui.mode='family';CommunicationBook.ready=true;LineUpdates.ready=true;
 Portal.family={id:'link',name:'Alice',school:'Lollipop',classId:'Starter 1 D',kind:'parent',points:5,attendance:[],submissions:[],announcements:[],assessments:[],lessons:[],history:[]};
 CommunicationBook.family={entries:[],contact:{},activity:[]};LineUpdates.parents.set('link',{ready:true,connected:false,name:'Lollipop',add_url:'https://line.me/R/ti/p/%40lollipop'});render();`;
test('a parent explicitly opts in and receives a private one-time code; students never get the parent connection controls',async()=>{
 const h=site();try{
  h.run(parentFixture);assert.ok(h.w.document.querySelector('#lineParentConsent input[required]'));
  h.run(`window.calls=[];PW.rpc=async(name,args)=>{calls.push({name,args});return {code:'CG-'+'B'.repeat(32)};};`);
  h.w.document.querySelector('#lineParentConsent input').checked=true;
  h.w.document.querySelector('#lineParentConsent').dispatchEvent(new h.w.Event('submit',{bubbles:true,cancelable:true}));
  await new Promise(r=>setImmediate(r));assert.match(h.w.document.querySelector('.line-code').textContent,/^CG-B{32}$/);
  assert.equal(h.run('calls[0].args.p_link'),'link');assert.equal(h.w.localStorage.length,0,'no code is persisted');
  h.run(`Portal.family.kind='student';render();`);assert.equal(h.w.document.querySelector('#lineParentPanel'),null);
 }finally{h.w.close();}
});
test('a delayed LINE connection response after sign-out cannot display a former child connection or code',async()=>{
 const h=site();try{
  h.run(parentFixture);h.run(`window.reply=null;PW.rpc=()=>new Promise(r=>reply=r);`);
  h.w.document.querySelector('[data-line="parent-refresh"]').click();
  h.run(`PW.leaveOnline();reply({ready:true,connected:true,name:'Old school'});`);
  await new Promise(r=>setImmediate(r));assert.equal(h.run('LineUpdates.parents.size'),0);assert.equal(h.run('LineUpdates.code'),null);
 }finally{h.w.close();}
});
test('LINE account credentials are only offered to an administrator and never prefilled',async()=>{
 const h=site();try{
  h.run(`PW.online=true;PW.user={id:'admin',email:'shafiphysika@gmail.com'};PW.admin=true;PW.schools=[{id:'school',name:'Lollipop'}];PW.school='school';LineUpdates.ready=true;LineUpdates.configs.set('school',{configured:false});ui.mode='account';render();`);
  assert.equal(h.w.document.querySelector('#lineToken').type,'password');assert.equal(h.w.document.querySelector('#lineToken').value,'');
  assert.equal(h.w.document.querySelector('#lineSecret').value,'');
  h.run(`PW.admin=false;render();`);assert.equal(h.w.document.querySelector('#lineChannelForm'),null);
 }finally{h.w.close();}
});
