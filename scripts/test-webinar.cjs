const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto'),path=require('path');
const site=path.resolve(__dirname,'..');
let now=Date.UTC(2026,10,12),mail=[],fail=false,locked=false,tables={};
class MockDate extends Date{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}}
class Sheet{constructor(){this.rows=[];}getLastRow(){return this.rows.length;}deleteRow(row){this.rows.splice(row-1,1);}appendRow(r){this.rows.push([...r]);}setFrozenRows(){}getRange(r,c,h=1,w=1){const read=()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>this.rows[r-1+i]?.[c-1+j]??''));const write=v=>v.forEach((cells,i)=>cells.forEach((v,j)=>{this.rows[r-1+i]??=[];this.rows[r-1+i][c-1+j]=v;}));return{getValues:read,getDisplayValues:()=>read().map(r=>r.map(String)),getValue:()=>read()[0][0],setValues:write,setNumberFormat(format){assert.equal(format,"@");},setValue:v=>write([[v]])};}}
let reservations=0,quotaFailure=false;
const ctx=vm.createContext({console:{error(){}},Date:MockDate,LockService:{getScriptLock:()=>({tryLock:()=>!locked,releaseLock(){}})},SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:n=>tables[n],insertSheet:n=>(tables[n]=new Sheet())}),flush(){}},Utilities:{getUuid:crypto.randomUUID},MailApp:{sendEmail:m=>{mail.push(m);if(fail)throw Error('uncertain');}},ScriptApp:{getService:()=>({getUrl:()=> 'https://script.example/exec'})},reservePublicMail_:()=>{if(quotaFailure)throw Error('quota');reservations++;},json_:o=>JSON.parse(JSON.stringify(o)),page_:(title,message,success)=>({title,message,success}),email_:v=>{if(typeof v!=='string'||!/^\S+@\S+\.\S+$/.test(v))throw Error('email');return v.trim().toLowerCase();},sheetText_:v=>/^[=+@\-\t\r]/.test(v)?"'"+v:v,escape_:v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),findRow_:(t,c,v)=>t.rows.findIndex((r,i)=>i>0&&r[c-1]===v)+1});
vm.runInContext(fs.readFileSync(path.join(site,'integrations/google-apps-script/Webinars.gs'),'utf8'),ctx);
const data={eventId:'architect-sustainable-design',consentVersion:'webinar-prereg-v1',fullName:'زینب غلامپور',phone:'09123456789',email:'test@example.org',consent:true};
vm.runInContext(fs.readFileSync(path.join(site,'integrations/google-apps-script/Code.gs'),'utf8'),ctx);
ctx.json_=o=>JSON.parse(JSON.stringify(o));
ctx.page_=(title,message,success)=>({title,message,success});
ctx.HtmlService={createHtmlOutput(html){return {html,success:html.includes('ثبت‌نام شما تأیید شد'),setTitle(title){this.title=title;return this;},addMetaTag(){return this;}};}};
const post=d=>ctx.doPost({parameter:{service:'webinar',payload:JSON.stringify(d)}});
const confirm=token=>ctx.doGet({parameter:{webinarConfirm:token}});let count=0;const check=(truth)=>{assert(truth);count++;};
check(post({...data,consent:false}).ok===false);check(post({...data,eventId:'unknown'}).ok===false);check(post({...data,email:'bad'}).ok===false);check(post({...data,fullName:''}).ok===false);check(mail.length===0);
check(post(data).status==='pending-confirmation');check(mail.length===1);check(tables.WebinarRegistrations.rows.length===2);const token=tables.WebinarRegistrations.rows[1][6];check(mail[0].body.includes(token));check(!mail[0].subject.includes('Newsletter'));
check(post({...data,phone:'09999999999'}).status==='pending-confirmation');check(mail.length===1);check(tables.WebinarRegistrations.rows[1][14]==='09123456789');check(confirm(token).title==='ثبت‌نام شما تأیید شد');check(tables.WebinarRegistrations.rows[1][5]==='confirmed');check(confirm(token).success);check(post(data).status==='already-confirmed');check(mail.length===1);
check(!confirm('not-a-token').success);check(!confirm(crypto.randomUUID()+crypto.randomUUID()).success);
fail=true;check(post({...data,email:'uncertain@example.org'}).mailState==='unknown');check(post({...data,email:'uncertain@example.org'}).mailState==='unknown');check(mail.length===2);fail=false;
const expiredRow = [...tables.WebinarRegistrations.rows[2]];
now+=8*86400000;
check(!confirm(expiredRow[6]).success);
check(post({...data,email:'uncertain@example.org'}).mailState==='sent');
check(mail.length===3);
check(tables.WebinarRegistrations.rows[2][0]===expiredRow[0]);
check(tables.WebinarRegistrations.rows[2][6]!==expiredRow[6]);
check(!confirm(expiredRow[6]).success);
for (const fullName of ['=FORMULA', 'Test User', 'علی Smith', 'علی ۲']) check(post({...data,fullName}).ok === false);
for (const phone of [undefined, '', '   ', '+() -', '۰۹۱۲۳۴۵۶۷۸۹', '٠٩١٢٣٤٥٦٧٨٩', '123456', '1234567890123456', '+0123456789', '++447911123456', '0912 345 6789']) check(post({...data,phone}).ok === false);
check(post({...data,phone:'+447911123456',email:'international@example.org'}).ok);
check(tables.WebinarRegistrations.rows[3][14] === "'+447911123456");
quotaFailure=true;check(post({...data,email:'quota@example.org'}).ok===false);check(mail.length===4);quotaFailure=false;
locked=true;check(post(data).ok===false);locked=false;
check(post({...data,website:'bot'}).ok);check(mail.length===4);
const oldHeader=tables.WebinarRegistrations.rows[0][0];tables.WebinarRegistrations.rows[0][0]='unexpected';check(post(data).ok===false);tables.WebinarRegistrations.rows[0][0]=oldHeader;
check(ctx.doGet({parameter:{service:'webinar'}}).eventId===data.eventId);
check(tables.WebinarEvents.rows[1][0]===data.eventId);
check(tables.WebinarEvents.rows[1][1]==='جایگاه معمار در فرایند طراحی پایدار');
check(post({...data,occupation:'invalid'}).ok===false);
check(post({...data,newsletterConsent:'yes'}).ok===false);
check(post({...data,occupation:'architect',sustainabilityFamiliarity:'some',newsletterConsent:true}).status==='already-confirmed');
check(tables.WebinarRegistrations.rows[1][10]==='');check(tables.WebinarRegistrations.rows[1][11]==='');check(tables.WebinarRegistrations.rows[1][12]===false);
const originalTable=tables.WebinarRegistrations,originalRow=originalTable.rows[1].slice(0,10),originalId=originalRow[0];
tables.WebinarRegistrations=new Sheet();tables.WebinarRegistrations.rows=[originalTable.rows[0].slice(0,10),originalRow];
check(post(data).status==='already-confirmed');check(tables.WebinarRegistrations.rows[0].length===16);check(tables.WebinarRegistrations.rows[1][0]===originalId);tables.WebinarRegistrations=originalTable;
for (const email of ['نام@example.com', 'name@دامنه.com', 'a@localhost', 'a..b@example.com', 'a@-example.com', 'a@example.c']) check(post({...data,email}).ok===false);
const previousMailCount=mail.length,previousToken=tables.WebinarRegistrations.rows[2][6];
check(post({...data,email:'uncertain@example.org',resend:true}).mailState==='sent');check(mail.length===previousMailCount+1);check(tables.WebinarRegistrations.rows[2][6]===previousToken);
check(mail[mail.length-1].htmlBody.includes('border-top:4px solid #21513b'));check(mail[mail.length-1].htmlBody.includes('font-size:18px'));check(mail[mail.length-1].htmlBody.includes('font-weight:bold'));check(mail[mail.length-1].htmlBody.includes('design-process.jpg'));check(mail[mail.length-1].htmlBody.includes('Vazirmatn-Regular.ttf'));

check(post({...data,phone:'۰۹۱۲۳۴۵۶۷۸۹',educationLevel:'master'}).ok===false);
check(tables.WebinarRegistrations.rows[1][14]==='09123456789');check(tables.WebinarRegistrations.rows[1][15]==='');
check(tables.WebinarRegistrations.rows[1][8] instanceof Date);
check(tables.WebinarRegistrations.rows[1][3] === data.fullName);
check(post({...data,phone:123}).ok===false);check(post({...data,phone:'<script>'}).ok===false);check(post({...data,educationLevel:'invalid'}).ok===false);
new vm.Script(fs.readFileSync(path.join(site,'integrations/google-apps-script/Code.gs'),'utf8'));
new vm.Script(fs.readFileSync(path.join(site,'js/events.js'),'utf8'));
vm.runInContext(fs.readFileSync(path.join(site,'integrations/google-apps-script/AdminConsole.gs'),'utf8'),ctx);
ctx.licenseAdmin_=()=>{};
ctx.licenseHash_=input=>crypto.createHash('sha256').update(input).digest('hex');
ctx.LockService.getScriptLock=()=>({tryLock:()=>true,waitLock(){},releaseLock(){}});
const manual={...data,phone:'+4915123456789',email:'manual@example.org',action:'add',status:'pending'};
const mailBeforeAdmin=mail.length;
ctx.adminManageWebinarRegistration(manual);
check(mail.length===mailBeforeAdmin);
assert.throws(()=>ctx.adminManageWebinarRegistration(manual),/already registered/);
const manage=(action,extra={})=>{
  const {values}=ctx.adminWebinarRows_(data.eventId).find(({values})=>values[2]===manual.email);
  return ctx.adminManageWebinarRegistration({eventId:data.eventId,id:values[0],revision:ctx.licenseHash_(JSON.stringify(values)),action,...extra});
};
check(post(manual).mailState==='sent');
const manualToken=tables.WebinarRegistrations.rows.at(-1)[6];
manage('edit',{status:'pending',fullName:'زينب',email:manual.email,phone:'+447911123456'});
check(tables.WebinarRegistrations.rows.at(-1)[3]==='زينب');
check(tables.WebinarRegistrations.rows.at(-1)[6]===manualToken);
assert.throws(()=>manage('edit',{status:'confirmed',fullName:'زينب',email:data.email,phone:manual.phone}),/already registered/);
manage('status',{status:'confirmed'});
manage('edit',{status:'confirmed',fullName:'زينب',email:'changed@example.org',phone:manual.phone});
check(tables.WebinarRegistrations.rows.at(-1)[5]==='pending');
check(tables.WebinarRegistrations.rows.at(-1)[8]==='');
manual.email='changed@example.org';
check(!confirm(manualToken).success);
assert.throws(()=>manage('delete',{confirmEmail:'wrong@example.org'}),/confirm permanent/);
manage('delete',{confirmEmail:manual.email});
check(!ctx.adminWebinarRows_(data.eventId).some(({values})=>values[2]===manual.email));
check(mail.length===mailBeforeAdmin+1);
const users = new Sheet();
users.rows = [['id'], ['user1', '', 'reader@example.org', 'Reader']];
const newsletter = new Sheet();
newsletter.rows = [['id'], ['sub1', 'user1', 'reader@example.org', 'v1', new Date(now), 'subscribed']];
tables.Users = users;
tables.Newsletter = newsletter;
ctx.licenseWithProduct_ = (_, fn) => fn();
ctx.licenseProduct_ = () => 'nexosolve';
ctx.licenseProducts_ = () => [{id:'nexosolve', name:'NexoSolve'}];
const ledger = {
  Accounts: [{value:{id:'acct',email:'reader@example.org',trialStart:now-1000,trialEnd:now+1000}}],
  Licenses: [{key:'direct',value:{product:'nexosolve',account:'acct',startsAt:now-1000,endsAt:now+1000}}],
  Vouchers: [
    {key:'redeemed',value:{product:'nexosolve',account:'acct',startsAt:now-1000,endsAt:now+1000}},
    {key:'available',value:{product:'nexosolve',redeemBy:now+1000}},
  ],
};
ctx.licenseRows_ = name => ledger[name];
const course = new Sheet();
const courseRow = Array(24).fill('');
courseRow[0]='course-registration'; courseRow[1]=new Date(now-2000);
courseRow[2]='Course Reader'; courseRow[3]='course@example.org'; courseRow[17]='approved';
course.rows=[['id'],courseRow];
tables.CourseTest=course;
ctx.WORKSHOP_BOOK='test';
ctx.WORKSHOP_HEADERS=Array(24);
ctx.workshopCourses_=()=>[{id:'course-test',name:'Course test',sheet:'CourseTest'}];
ctx.workshopSheet_=()=>course;
ctx.SpreadsheetApp.openById=()=>ctx.SpreadsheetApp.getActiveSpreadsheet();
const snapshot = ctx.adminSnapshot('nexosolve');
check(snapshot.registrations.some(row=>row.kind==='Course' && row.eventId==='course-test' && row.submittedAt===now-2000));
check(snapshot.registrations.findIndex(row=>row.kind==='Newsletter') < snapshot.registrations.findIndex(row=>row.kind==='Course'));
check(snapshot.registrations.some(row=>row.kind==='Newsletter' && row.name==='Reader' && row.submittedAt===now));
check(snapshot.registrations.some(row=>row.kind==='Webinar' && row.eventId==='webinar:'+data.eventId));
check(snapshot.licenses.some(row=>row.id==='redeemed' && row.source==='Voucher' && row.startsAt===now-1000));
check(snapshot.licenses.some(row=>row.source==='Trial'));
check(snapshot.vouchers.length===1 && snapshot.vouchers[0].id==='available');
for (const fullName of ['زینب', 'زينب', 'كاظم', 'زَيْنَب', 'علی‌رضا']) {
  check(post({...data,fullName}).ok === true);
}
const legacyEventId = 'sustainable-development-introduction';
const legacyToken = crypto.randomUUID() + crypto.randomUUID();
tables.WebinarEvents.appendRow([legacyEventId,'Legacy webinar','Legacy webinar','','','upcoming','https://nexonest.com/events/sustainable-development/',data.consentVersion,new Date()]);
const legacyRegistration = [...tables.WebinarRegistrations.rows[1]];
legacyRegistration[0] = 'legacy-registration';
legacyRegistration[1] = legacyEventId;
legacyRegistration[5] = 'pending';
legacyRegistration[6] = legacyToken;
legacyRegistration[7] = new Date(now);
legacyRegistration[8] = '';
tables.WebinarRegistrations.appendRow(legacyRegistration);
const mailBeforeLegacyAttempt = mail.length;
check(post({...data,eventId:legacyEventId}).ok === false);
check(mail.length === mailBeforeLegacyAttempt);
check(confirm(legacyToken).success);
check(tables.WebinarRegistrations.rows.at(-1)[5] === 'confirmed');
check(mail[0].subject.includes(tables.WebinarEvents.rows[1][1]));

console.log(JSON.stringify({checks:count,mail:'mock only',result:'passed'}));
