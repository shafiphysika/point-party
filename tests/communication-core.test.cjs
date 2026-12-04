const {test}=require('node:test'),assert=require('node:assert/strict');
const core=require('../communication-core.js');
test('LINE links accept official add-friend and group links, with no credential or lookalike hosts',()=>{
 assert.equal(core.lineUrl('https://lin.ee/SchoolABC'),'https://lin.ee/SchoolABC');
 assert.equal(core.lineUrl('https://line.me/R/ti/p/@school'),'https://line.me/R/ti/p/@school');
 for(const url of ['javascript:alert(1)','https://line.me.evil.org/join','https://user:pass@line.me/join','http://lin.ee/test'])assert.equal(core.lineUrl(url),'');
});
test('communication records preserve the dated book fields and server author without retaining arbitrary fields',()=>{
 const entry=core.cleanEntry({id:'id',entry_date:'2026-12-04',classwork:'Read pages 10–11',homework:'Workbook p. 8',homework_due:'2026-12-05',reminders:'Bring crayons',teacher_name:'Ms. Lin',version:3,secret:'hidden'});
 assert.equal(entry.classwork,'Read pages 10–11');assert.equal(entry.teacher_name,'Ms. Lin');assert.equal(entry.version,3);
 assert.equal(entry.homework_due,'2026-12-05');assert.equal(entry.secret,undefined);
});
