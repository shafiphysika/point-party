(function(root){
 'use strict';
 const text=(v,max=120)=>String(v??'').slice(0,max);
 const date=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v))?String(v):'';
 function lineUrl(value){
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['line.me','www.line.me','lin.ee','page.line.me'].includes(u.hostname)?u.href:'';}catch{return '';}
 }
 function cleanEntry(v={}){return {
  id:text(v.id,80),entry_date:date(v.entry_date),level:text(v.level),textbook:text(v.textbook),
  classwork:text(v.classwork,8000),homework:text(v.homework,8000),homework_due:date(v.homework_due),
  reminders:text(v.reminders,4000),published:v.published===true,teacher_name:text(v.teacher_name,80),
  created_teacher_name:text(v.created_teacher_name,80),updated_at:text(v.updated_at,60),
  version:Number.isInteger(v.version)&&v.version>=0?v.version:0
 };}
 const api={lineUrl,cleanEntry};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CommunicationCore=api;
})(typeof window==='undefined'?globalThis:window);
