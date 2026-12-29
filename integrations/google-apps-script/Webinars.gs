// Event-only double opt-in. Never adds newsletter consent, products or licenses.
const WEBINAR_EVENT_ID = 'climatic-form-finding';
const WEBINAR_CONSENT_VERSION = 'webinar-prereg-v1';
const WEBINAR_HEADERS = ['RegistrationId','EventId','Email','FullName','ConsentVersion','Status','Token','SubmittedAt','ConfirmedAt','MailState','Occupation','SustainabilityFamiliarity','NewsletterOptIn','NewsletterRequestedAt','Phone','EducationLevel'];

function webinarEvent_(id) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let table = book.getSheetByName('WebinarEvents');
  const headers = ['EventId','TitleFa','TitleEn','SubtitleFa','Presenter','Status','PageUrl','ConsentVersion','UpdatedAt'];
  if (!table) { table=book.insertSheet('WebinarEvents'); table.appendRow(headers); table.setFrozenRows(1); }
  if (table.getRange(1,1,1,headers.length).getValues()[0].join('|') !== headers.join('|')) throw new Error('Unexpected event schema.');
  if (id === WEBINAR_EVENT_ID && !findRow_(table,1,id)) {
    table.appendRow([id,'فرم‌یابی اقلیمی محاسباتی','Computational Climatic Form-Finding','وبینار چهارم و پایانی نکسونست','حسین نظری','upcoming','https://nexonest.com/events/?event='+id,WEBINAR_CONSENT_VERSION,new Date()]);
  }
  const row=findRow_(table,1,id);
  if (!row) return null;
  const v=table.getRange(row,1,1,headers.length).getValues()[0];
  return {id:v[0],titleFa:v[1],titleEn:v[2],subtitleFa:v[3],presenter:v[4],status:v[5],pageUrl:v[6],consentVersion:v[7]};
}

function webinarInfo_() {
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ok:false,error:'Service busy.'});
  try { const event=webinarEvent_(WEBINAR_EVENT_ID); return json_({ok:true,service:'webinar',eventId:event.id,consentVersion:event.consentVersion,event:event}); }
  finally { lock.releaseLock(); }
}

function webinarTable_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let table = book.getSheetByName('WebinarRegistrations');
  if (!table) {
    table = book.insertSheet('WebinarRegistrations');
    table.appendRow(WEBINAR_HEADERS);
    table.setFrozenRows(1);
  }
  const header = table.getRange(1,1,1,WEBINAR_HEADERS.length).getValues()[0];
  const blank=header.findIndex(value=>value==='');
  const populated=blank<0 ? header.length : blank;
  if (populated<10 || header.slice(0,populated).join('|')!==WEBINAR_HEADERS.slice(0,populated).join('|') || !header.slice(populated).every(value=>value==='')) throw new Error('Unexpected webinar schema.');
  if (populated<WEBINAR_HEADERS.length) table.getRange(1,populated+1,1,WEBINAR_HEADERS.length-populated).setValues([WEBINAR_HEADERS.slice(populated)]);

  return table;
}

function webinarPost_(event) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ok:false,error:'سامانه مشغول است؛ کمی بعد دوباره تلاش کنید.'});
  try {
    const raw = event && event.parameter && event.parameter.payload;
    if (typeof raw !== 'string' || raw.length > 4000) throw new Error('Invalid payload.');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid request.');
    if (data.website) return json_({ok:true,status:'pending-confirmation'});
    if (typeof data.eventId !== 'string' || !/^[a-z0-9-]{1,80}$/.test(data.eventId)) throw new Error('Invalid event.');
    const webinar=data.eventId === WEBINAR_EVENT_ID ? webinarEvent_(data.eventId) : null;
    if (!webinar || webinar.status !== 'upcoming' || data.consentVersion !== webinar.consentVersion || data.consent !== true) throw new Error('Invalid event or consent.');
    const address = typeof data.email === 'string' ? data.email.trim() : '';
    if (address.length > 254 || address.indexOf('@') > 64 || !/^[A-Za-z0-9!#$%&'*+=?^_~\/\x60\x7b\x7c\x7d\-]+(?:\.[A-Za-z0-9!#$%&'*+=?^_~\/\x60\x7b\x7c\x7d\-]+)*@[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)*\.(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9](?:[A-Za-z0-9\-]{0,57}[A-Za-z0-9])?)$/.test(address)) {
      return json_({ok:false,error:'ایمیل را با حروف و ارقام انگلیسی و به شکل name@example.com وارد کنید.'});
    }
    const email = email_(address);
    const name = typeof data.fullName === 'string' ? data.fullName.trim() : '';
    if (data.fullName?.length > 120 || !/^(?:(?=\p{Script_Extensions=Arabic})\p{L})(?:(?=\p{Script_Extensions=Arabic})[\p{L}\p{M}]|[ ‌‍])*$/u.test(name)) {
      return json_({ok:false,error:'نام و نام خانوادگی را با حروف فارسی وارد کنید.'});
    }
    const occupation=data.occupation || '', familiarity=data.sustainabilityFamiliarity || '';
    if (!['','architect','student','researcher','other'].includes(occupation) || !['','new','some','experienced'].includes(familiarity)) throw new Error('Invalid profile choices.');
    if (data.newsletterConsent != null && typeof data.newsletterConsent !== 'boolean') throw new Error('Invalid newsletter choice.');
    const phone = typeof data.phone === 'string' ? data.phone.trim() : '';
    const education=data.educationLevel || '';
    if (!/^(?:[0-9]{7,15}|\+[1-9][0-9]{6,14})$/.test(phone)) {
      return json_({ok:false,error:'شماره تماس را با ۷ تا ۱۵ رقم انگلیسی و بدون فاصله وارد کنید. کد کشور را می‌توانید با + اضافه کنید.'});
    }
    if (!['','diploma','associate','bachelor','master','doctorate','other'].includes(education)) throw new Error('Invalid optional profile.');
    const table = webinarTable_();
    let row = 0;
    if (table.getLastRow() > 1) {
      const records = table.getRange(2,1,table.getLastRow()-1,WEBINAR_HEADERS.length).getValues();
      const match = records.findIndex(record => record[1] === webinar.id && String(record[2]).toLowerCase() === email);
      if (match >= 0) row = match + 2;
    }
    let pending;
    let previousRegistrationId;
    if (row) {
      const previous = table.getRange(row,1,1,WEBINAR_HEADERS.length).getValues()[0];
      previousRegistrationId = previous[0];
      if (previous[5] === 'confirmed') return json_({ok:true,status:'already-confirmed'});
      const age = Date.now() - new Date(previous[7]).getTime();
      if (previous[5] === 'pending' && previous[6] && age >= 0 && age < 7*86400000) {
        if (data.resend !== true) return json_({ok:true,status:'pending-confirmation',mailState:String(previous[9])});
        pending=previous;
      }
    }
    reservePublicMail_('webinar',email);
    const token = pending ? pending[6] : Utilities.getUuid() + Utilities.getUuid();
    row = row || table.getLastRow()+1;
    if (!pending) {
      table.getRange(row,15).setNumberFormat("@");
      table.getRange(row,1,1,WEBINAR_HEADERS.length).setValues([[
        previousRegistrationId || 'web_' + Utilities.getUuid(),webinar.id,email,sheetText_(name),webinar.consentVersion,
        'pending',token,new Date(),'', 'sending',occupation,familiarity,data.newsletterConsent === true,data.newsletterConsent === true ? new Date() : '',sheetText_(phone),education
      ]]);
    }
    table.getRange(row,10).setValue('sending');
    SpreadsheetApp.flush();
    try {
      MailApp.sendEmail(webinarMessage_(pending ? String(pending[3]) : name,email,token,webinar));
      table.getRange(row,10).setValue('sent');
    } catch (error) {
      // Delivery may have happened. Preserve the challenge and do not resend on retry.
      table.getRange(row,10).setValue('unknown');
    }
    SpreadsheetApp.flush();
    return json_({ok:true,status:'pending-confirmation',mailState:table.getRange(row,10).getValue()});
  } catch (error) {
    console.error('Webinar registration failed.');
    return json_({ok:false,error:error.publicMessage || 'درخواست ثبت نشد؛ اطلاعات را بررسی کنید یا کمی بعد تلاش کنید.'});
  } finally { lock.releaseLock(); }
}

function webinarMessage_(name,email,token,event) {
  const url=ScriptApp.getService().getUrl()+'?webinarConfirm='+encodeURIComponent(token);
  const safe=value=>escape_(String(value));
  const titleFa=event.titleFa.replace('توسعهٔ پایدار','توسعه پایدار');
  const title=titleFa+' '+event.subtitleFa;
  const posters = {
    'climatic-form-finding': 'climatic-form-finding/poster.jpg',
    'computational-thinking': 'computational-thinking/poster.png',
    'architect-sustainable-design': 'architect-sustainable-design/design-process.jpg'
  };
  const artwork='https://nexonest.com/assets/webinars/' + (posters[event.id] || posters['architect-sustainable-design']);
  const font='Vazirmatn,Tahoma,Arial,sans-serif';
  const html='<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<style>@font-face{font-family:Vazirmatn;font-style:normal;font-weight:400;src:url(https://nexonest.com/assets/fonts/Vazirmatn-Regular.ttf) format("truetype")}@font-face{font-family:Vazirmatn;font-style:normal;font-weight:700;src:url(https://nexonest.com/assets/fonts/Vazirmatn-Bold.ttf) format("truetype")}@media screen and (max-width:480px){.email-content{padding:28px 24px 32px!important}.email-title{font-size:27px!important;line-height:44px!important}}</style>'+
    '<!--[if mso]><style>body,table,td,p,a,h1{font-family:Tahoma,Arial,sans-serif!important}</style><![endif]--></head>'+
    '<body style="margin:0;background:#f5eee3;-webkit-text-size-adjust:100%;font-family:'+font+'"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px">'+
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;border:1px solid #d4ccbb;border-top:4px solid #21513b;background:#fffaf2;color:#173b2b;font-family:'+font+'">'+
    '<tr><td style="padding:28px 30px 16px;font-size:13px;letter-spacing:2px;color:#21513b" dir="ltr">NEXONEST <span dir="rtl" lang="fa" style="float:right;font-size:14px;letter-spacing:0">تأیید ثبت‌نام</span></td></tr>'+
        '<tr><td class="email-content" dir="rtl" style="padding:32px 36px 36px;text-align:right;font-family:'+font+';font-size:18px;line-height:36px;font-weight:400">'+
    '<h1 class="email-title" style="font-family:'+font+';font-size:30px;line-height:48px;margin:0 0 4px;font-weight:bold">'+safe(titleFa)+'</h1><p style="margin:0 0 12px;color:#21513b;font-size:20px;line-height:36px">'+safe(event.subtitleFa)+'</p>'+

    '<p style="margin:0 0 16px">سلام '+safe(name)+'،</p><p style="margin:0 0 22px">برای تأیید نشانی ایمیل و تکمیل ثبت‌نام وبینار، دکمهٔ زیر را بزن.</p>'+
    '<table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#173b2b" style="padding:14px 24px"><a href="'+safe(url)+'" style="font-family:'+font+';font-size:18px;line-height:30px;font-weight:bold;color:#ffffff;text-decoration:none;display:inline-block">تأیید ثبت‌نام ←</a></td></tr></table>'+
    '<p style="margin:32px 0 16px;padding-top:24px;border-top:1px solid #d4ccbb;font-size:17px;line-height:34px">لینک ورود به وبینار به همین ایمیل ارسال می‌شود.</p><p style="font-size:15px;line-height:30px;color:#4a5c50;margin:0">این لینک هفت روز اعتبار دارد. اگر این درخواست را نفرستاده‌ای، ایمیل را نادیده بگیر.</p>'+
    '<img src="'+safe(artwork)+'" width="528" alt="تصویرسازی فرایند طراحی معماری" style="display:block;width:100%;max-width:528px;height:auto;margin:24px auto 0;border:0">'+
    '<p dir="ltr" style="font-family:Arial,sans-serif;font-size:12px;line-height:20px;color:#4a5c50;text-align:left;margin:32px 0 0">NEXONEST · EVENTS</p></td></tr></table></td></tr></table></body></html>';
  return {to:email,name:'NexoNest',subject:'تأیید ثبت‌نام وبینار | '+titleFa,body:'سلام '+name+'\nبرای تأیید ثبت‌نام «'+title+'» این لینک را باز کنید:\n'+url+'\nاین لینک هفت روز اعتبار دارد. لینک ورود به وبینار به همین ایمیل ارسال می‌شود.',htmlBody:html};
}

function webinarResultPage_(state, event) {
  const label = event?.id === 'architect-sustainable-design'
    ? 'وبینار دوم | نقش معمار در طراحی پایدار'
    : event?.titleFa || 'تأیید ثبت‌نام وبینار';
  const results = {
    confirmed: ['ثبت‌نام شما تأیید شد', 'لینک ورود به وبینار به ایمیل تأییدشدهٔ شما ارسال می‌شود.'],
    invalid: ['لینک تأیید معتبر نیست', 'لطفاً از لینک داخل ایمیل تأیید ثبت‌نام استفاده کنید.'],
    expired: ['مهلت تأیید به پایان رسیده است', 'به صفحهٔ وبینار برگردید و دوباره ثبت‌نام کنید.'],
    retry: ['لطفاً دوباره تلاش کنید', 'چند لحظهٔ دیگر همین لینک را دوباره باز کنید.']
  };
  const [title, message] = results[state];
  const calendarPanel = state === 'confirmed' && event?.id === 'architect-sustainable-design'
    ? '<section style="margin-block:0 20px"><p style="margin-bottom:8px">جمعه ۲۰ آذر ۱۴۰۵، ساعت ۱۹ تا ۲۰ به وقت تهران</p><a href="https://calendar.google.com/calendar/render?action=TEMPLATE&amp;text=%D9%88%D8%A8%DB%8C%D9%86%D8%A7%D8%B1%20%D8%AF%D9%88%D9%85%20%D9%86%DA%A9%D8%B3%D9%88%D9%86%D8%B3%D8%AA%20%7C%20%D8%AC%D8%A7%DB%8C%DA%AF%D8%A7%D9%87%20%D9%85%D8%B9%D9%85%D8%A7%D8%B1%20%D8%AF%D8%B1%20%D9%81%D8%B1%D8%A7%DB%8C%D9%86%D8%AF%20%D8%B7%D8%B1%D8%A7%D8%AD%DB%8C%20%D9%BE%D8%A7%DB%8C%D8%AF%D8%A7%D8%B1&amp;dates=20261211T153000Z%2F20261211T163000Z&amp;ctz=Asia%2FTehran&amp;location=https%3A%2F%2Flms.art.ac.ir%2Fbbb%2FOnlineSession%2F125" target="_blank" rel="noopener noreferrer">افزودن به Google Calendar</a></section>'
    : '';
  return HtmlService.createHtmlOutput(
    '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><style>' +
    '@font-face{font-family:Vazir;src:url(https://nexonest.com/assets/fonts/Vazir-Regular.woff2)}@font-face{font-family:Vazir;src:url(https://nexonest.com/assets/fonts/Vazir-Bold.woff2);font-weight:700}' +
    '*{box-sizing:border-box}body{margin:0;padding:24px;background:#f5eee3;color:#173b2b;font:18px/1.9 Vazir,Tahoma,Arial,sans-serif;display:grid;min-height:100vh;place-items:center}main{width:min(100%,560px);padding:clamp(24px,6vw,48px);background:#fffaf2;border:1px solid #d4ccbb;border-top:4px solid #21513b}h1{font-size:clamp(26px,5vw,36px);line-height:1.5;margin:16px 0 8px}p{margin:0 0 24px;color:#4a5c50}small{color:#21513b;font-weight:700}a{display:inline-block;padding:8px 18px;color:white;background:#173b2b;border-radius:6px;text-decoration:none}' +
    '</style></head><body><main><small>' + escape_(label) + '</small><h1>' + title + '</h1><p>' + message + '</p>' + calendarPanel +
    '<a href="https://nexonest.com/events/" target="_top">بازگشت به صفحهٔ وبینار</a></main></body></html>'
  ).setTitle(title).addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function webinarConfirm_(token) {
  if (typeof token !== 'string' || !/^[a-f0-9-]{72}$/i.test(token)) return webinarResultPage_('invalid');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return webinarResultPage_('retry');
  try {
    const table = webinarTable_();
    const row = findRow_(table,7,token);
    if (!row) return webinarResultPage_('invalid');
    const record = table.getRange(row,1,1,WEBINAR_HEADERS.length).getValues()[0];
    const event=webinarEvent_(String(record[1]));
    if (!event) return webinarResultPage_('invalid');
    if (record[5] === 'confirmed') return webinarResultPage_('confirmed', event);
    const age = Date.now() - new Date(record[7]).getTime();
    if (!Number.isFinite(age) || age < 0 || age >= 7*86400000) return webinarResultPage_('expired', event);
    if (record[5] !== 'pending') return webinarResultPage_('invalid');
    table.getRange(row,6,1,4).setValues([['confirmed',record[6],record[7],new Date()]]);
    SpreadsheetApp.flush();
    return webinarResultPage_('confirmed', event);
  } catch (error) {
    return webinarResultPage_('retry');
  } finally { lock.releaseLock(); }
}
