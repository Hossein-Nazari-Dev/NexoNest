// Quota-aware campaign delivery; existing newsletter records remain in Code.gs.
function sendNewsletterBatch_(campaign, sendEmail = sendNexoBreakCampaignEmail_, addRecipients, selectRecipients) {
  licenseAdmin_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return 0;
  try {
    const recipients = selectRecipients ? selectRecipients() : newsletterCampaignRecipients_(addRecipients);
    const reserve = Number(PropertiesService.getScriptProperties().getProperty('NEWSLETTER_EMAIL_RESERVE') || '20');
    if (!Number.isInteger(reserve) || reserve < 0) throw new Error('Invalid newsletter email reserve.');
    const deliveries = licenseTable_('NewsletterDeliveries');
    const recorded = new Set(licenseRows_('NewsletterDeliveries').map(entry => entry.key));
    let deliveryRow = deliveries.getLastRow() + 1;
    const started = Date.now(); let sent = 0; let stopReason = 'complete';
    for (const [email, recipient] of recipients) {
      const key = licenseHash_(campaign + ':' + email);
      if (recorded.has(key)) continue;
      if (MailApp.getRemainingDailyQuota() <= reserve) { stopReason = 'quota'; break; }
      if (Date.now() - started > 5000) { stopReason = 'time'; break; }
      const reservation = deliveries.getRange(deliveryRow++, 1, 1, 2);
      reservation.setValues([[key, JSON.stringify({ status: 'sending', at: Date.now() })]]);
      SpreadsheetApp.flush();
      try {
        sendEmail(recipient.name, email, recipient.subscription);
        reservation.setValues([[key, JSON.stringify({ status: 'sent', at: Date.now() })]]);
        sent++;
      } catch (error) {
        reservation.setValues([[key, JSON.stringify({ status: 'review', at: Date.now() })]]);
        SpreadsheetApp.flush();
        throw error;
      }
    }
    SpreadsheetApp.flush();
    console.log('Newsletter batch sent=' + sent + ', stop=' + stopReason + ', remainingQuota=' + MailApp.getRemainingDailyQuota());
    return sent;
  } finally { lock.releaseLock(); }
}

function newsletterCampaignRecipients_(addRecipients) {
    const sheet = sheet_(NEWSLETTER);
    if (sheet.getLastRow() < 1) return new Map();
    const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
    const headers = values[0].map(value => nbNormalizeHeader_(value));
    const emailIndex = nbHeaderIndex_(headers, ['email', 'email address', 'emailatconsent', 'email at consent']);
    const statusIndex = nbHeaderIndex_(headers, ['status', 'subscription status']);
    const nameIndex = nbHeaderIndex_(headers, ['full name', 'name', 'display name']);
    if (emailIndex < 0 || statusIndex < 0) throw new Error('Newsletter email/status column missing.');
    const recipients = new Map();
    const unsubscribed = new Set();
    for (const row of values.slice(1)) {
      const email = nbClean_(row[emailIndex], 254).toLowerCase();
      if (!nbValidEmail_(email)) continue;
      const status = nbClean_(row[statusIndex], 80).toLowerCase();
      if (status === 'subscribed' && !recipients.has(email)) {
        recipients.set(email, { name: nameIndex >= 0 ? row[nameIndex] : 'there', subscription: row });
      } else if (status === 'unsubscribed') {
        unsubscribed.add(email);
      }
    }
    // Fail closed if conflicting rows exist for the same normalized address.
    for (const email of unsubscribed) recipients.delete(email);
    if (addRecipients) addRecipients(recipients, unsubscribed);
    return recipients;
}

// Owner-run only. Do not execute until the campaign has been approved.
function sendComputationalThinkingWebinarNewsletter() {
  return sendNewsletterBatch_('webinar-03-join-2026-12-25', sendComputationalThinkingWebinarEmail_, null, allWebinarCampaignRecipients_);
}

// Registration audience only; no event or confirmation-status segmentation.
function allWebinarCampaignRecipients_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('WebinarRegistrations');
  if (!sheet || sheet.getLastRow() < 1) throw new Error('Webinar registrations tab or headers missing.');
  const rows = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  const headers = rows[0].map(nbNormalizeHeader_);
  const emailIndex = nbHeaderIndex_(headers, ['email', 'email address']);
  if (emailIndex < 0) throw new Error('Webinar registration email column missing.');
  const recipients = new Map();
  for (const row of rows.slice(1)) {
    const email = String(row[emailIndex] || '').trim().toLowerCase();
    // A single syntactically valid mailbox, never a MailApp recipient list.
    if (email.length <= 254 && email.indexOf('@') <= 64 && /^[A-Za-z0-9!#$%&'*+=?^_~\/\x60\x7b\x7c\x7d\-]+(?:\.[A-Za-z0-9!#$%&'*+=?^_~\/\x60\x7b\x7c\x7d\-]+)*@[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)*\.(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9](?:[A-Za-z0-9\-]{0,57}[A-Za-z0-9])?)$/.test(email) && !recipients.has(email)) {
      recipients.set(email, {name: '', subscription: null});
    }
  }
  return recipients;
}

function sendComputationalThinkingWebinarEmail_(_name, email) {
  const message = computationalThinkingWebinarMessage_(email);
  message.inlineImages = {nexonestLogo: Utilities.newBlob(Utilities.base64Decode(NEXONEST_NEWSLETTER_LOGO_PNG), 'image/png', 'nexonest-logo.png')};
  MailApp.sendEmail(message);
}

// Pure message builder, also used to generate a no-send preview.
function computationalThinkingWebinarMessage_(email) {
  const subject = 'دعوت به وبینار سوم | تفکر محاسباتی در معماری و شهرسازی';
  const title = 'تفکر محاسباتی در معماری و شهرسازی';
  const date = 'جمعه ۴ دی ۱۴۰۵، ساعت ۱۹ به وقت تهران';
  const intro = 'چطور می‌توانیم فراتر از استفاده از کامپیوتر به‌عنوان ابزار طراحی، از تفکر محاسباتی برای حل مسئله و کشف راه‌حل‌های جدید در معماری استفاده کنیم؟';
  const invitation = 'در سومین وبینار، از مبانی تفکر محاسباتی تا نمونه‌های کاربردی در طراحی معماری صحبت می‌کنیم. از شما دعوت می‌کنیم در این نشست همراه ما باشید.';
  const joinUrl = 'https://lms.art.ac.ir/bbb/OnlineSession/125';
  const posterUrl = 'https://nexonest.com/assets/webinars/computational-thinking/poster.png';
  const plain = ['سلام و وقت بخیر', title, intro, invitation, date,
    'صورت‌بندی و تجزیه مسئله در طراحی\nاز تفکر الگوریتمی تا طراحی پارامتریک\nاسکریپت‌نویسی و خودکارسازی فرایندها',
    'ارائه‌دهنده: حسین نظری', 'دبیر نشست: سپهر درودی',
    'برگزارکننده: انجمن علمی معماری و انرژی دانشگاه هنر',
    'ورود به وبینار:\n' + joinUrl, 'NexoNest', 'ارتباط با ما: nexonest.contact@gmail.com'].join('\n\n');
  const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>@font-face{font-family:Vazir;src:url(https://nexonest.com/assets/fonts/Vazir-Regular.woff2) format("woff2");font-weight:400}@font-face{font-family:Vazir;src:url(https://nexonest.com/assets/fonts/Vazir-Bold.woff2) format("woff2");font-weight:700}@media(max-width:540px){.main-pad{padding:24px 20px!important}.hero-title{font-size:26px!important}.split{display:block!important;width:100%!important}.poster-cell{padding:0 0 24px!important}.poster-img{max-width:270px!important;margin:auto!important}}</style></head>
<body style="margin:0;background:#eae9e6;color:#242b3d"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#eae9e6"><tr><td align="center" style="padding:22px 10px">
<table role="presentation" dir="rtl" width="100%" cellspacing="0" cellpadding="0" style="max-width:660px;background:#fdfbf6;text-align:right;font-family:Vazir,Tahoma,Arial,sans-serif;font-size:15px;line-height:1.95;border:1px solid #d7d6d2">
<tr><td style="padding:13px 25px;background:#fdfbf6;border-bottom:1px solid #dedbd4"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="right" style="font-size:13px;color:#575c70">مجموعه وبینارهای طراحی پایدار</td><td align="left" dir="ltr"><img src="cid:nexonestLogo" width="36" height="36" alt="" style="vertical-align:middle;border:0"><span style="font-family:Arial,sans-serif;font-size:15px;font-weight:bold;color:#102c4b;vertical-align:middle"> NexoNest</span></td></tr></table></td></tr>
<tr><td class="main-pad" bgcolor="#363951" style="padding:30px 34px 28px;color:#fff"><p style="margin:0 0 12px;font-size:13px;color:#d4d7e6">دعوت به وبینار سوم</p><h1 class="hero-title" style="font-size:32px;line-height:1.55;margin:0;font-weight:700">تفکر محاسباتی<br>در معماری و شهرسازی</h1><p dir="ltr" style="margin:9px 0 0;text-align:right;font-family:Arial,sans-serif;font-size:17px;color:#e5e6f0">Computational Thinking</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:24px;border-top:1px solid #777a91"><tr><td style="padding:16px 0 0"><p style="margin:0;color:#d4d7e6;font-size:13px">جمعه، ۴ دی ۱۴۰۵</p><p style="margin:0;font-size:25px;font-weight:bold;line-height:1.6">ساعت ۱۹ <span style="font-weight:normal;font-size:13px;color:#d4d7e6">به وقت تهران</span></p></td><td align="left" style="padding-top:16px"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#f3efe5" align="center" style="border-radius:5px"><a href="${nbEscape_(joinUrl)}" style="display:inline-block;padding:12px 19px;font-weight:bold;color:#363951;text-decoration:none;font-size:15px">ورود به وبینار</a></td></tr></table></td></tr></table></td></tr>
<tr><td class="main-pad" style="padding:30px 32px 32px"><p style="margin:0 0 12px;font-weight:bold">سلام و وقت بخیر،</p><p style="margin:0 0 12px;font-size:17px;font-weight:bold;line-height:1.9">${nbEscape_(intro)}</p><p style="margin:0 0 26px;color:#52586a">${nbEscape_(invitation)}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td class="split poster-cell" width="43%" valign="top" style="padding-left:22px"><img class="poster-img" src="${nbEscape_(posterUrl)}" width="240" alt="پوستر رسمی وبینار سوم تفکر محاسباتی" style="display:block;width:100%;max-width:240px;height:auto;border:0;border-radius:4px"></td><td class="split" width="57%" valign="top"><h2 style="font-size:18px;line-height:1.7;margin:0 0 10px;color:#363951">در این نشست چه می‌آموزیم؟</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:8px 0;border-bottom:1px solid #dedbd4">صورت‌بندی و تجزیه مسئله در طراحی</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #dedbd4">از تفکر الگوریتمی تا طراحی پارامتریک</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #dedbd4">اسکریپت‌نویسی و خودکارسازی فرایندها</td></tr></table><p style="margin:20px 0 0;color:#73768a;font-size:12px">ارائه‌دهنده</p><p style="margin:0;font-size:18px;font-weight:bold">حسین نظری</p><p style="margin:12px 0 0;color:#73768a;font-size:12px">دبیر نشست</p><p style="margin:0;font-weight:bold">سپهر درودی</p><p style="margin:12px 0 0;font-size:13px;color:#52586a">برگزارکننده: انجمن علمی معماری و انرژی دانشگاه هنر</p></td></tr></table></td></tr>
<tr><td class="main-pad" bgcolor="#eeece7" style="padding:22px 32px;text-align:center"><p style="margin:0 0 12px;font-weight:bold;color:#363951">منتظر دیدار شما در این نشست هستیم.</p><table role="presentation" cellspacing="0" cellpadding="0" align="center"><tr><td bgcolor="#363951" style="border-radius:5px"><a href="${nbEscape_(joinUrl)}" style="display:inline-block;padding:12px 35px;color:white;font-weight:bold;text-decoration:none">ورود مستقیم به جلسه</a></td></tr></table></td></tr>
<tr><td style="padding:18px 25px;text-align:center;border-top:1px solid #dedbd4;color:#666b7b;font-size:12px"><p style="margin:0 0 5px">ارتباط با ما</p><a dir="ltr" href="mailto:nexonest.contact@gmail.com" style="font-family:Arial,sans-serif;color:#363951;text-decoration:none">nexonest.contact@gmail.com</a></td></tr>
</table></td></tr></table></body></html>`;
  return { to: email, name: 'NexoNest', subject: subject, body: plain, htmlBody: html };
}

function sendSustainableDesignWebinarNewsletter() {
  return sendNewsletterBatch_('sustainable-design-webinars-2026-12',
    sendSustainableDesignWebinarEmail_, addWebinarOneNewsletterRecipients_);
}

function addWebinarOneNewsletterRecipients_(recipients, unsubscribed) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('WebinarRegistrations');
  if (!sheet) throw new Error('Webinar registrations tab missing.');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const rows = sheet.getRange(2, 1, lastRow - 1, WEBINAR_HEADERS.length).getValues();
  for (const [, eventId, rawEmail, name, consentVersion, status] of rows) {
    if (eventId !== 'sustainable-development-introduction' ||
        consentVersion !== WEBINAR_CONSENT_VERSION || status !== 'confirmed') continue;
    const email = nbClean_(rawEmail, 254).toLowerCase();
    if (nbValidEmail_(email) && !recipients.has(email) && !unsubscribed.has(email)) {
      recipients.set(email, { name: name, subscription: null });
    }
  }
}

function sendSustainableDesignWebinarEmail_(_name, email, subscription) {
  const subject = 'خبرنامهٔ نکسونست | چکیدهٔ وبینار اول و ثبت‌نام وبینار دوم';
  const sections = [
    {
      title: 'چکیده و منابع وبینار اول',
      description: 'در وبینار «مقدمه‌ای بر توسعهٔ پایدار در محیط ساخته‌شده» بررسی کردیم که تصمیم‌های طراحی چه پیامدهایی برای مردم، منابع و هزینه‌ها دارند. چکیدهٔ فارسی و منابع جلسه را در وب‌سایت نکسونست بخوانید.',
      label: 'مشاهدهٔ چکیده و منابع',
      url: 'https://nexonest.com/events/sustainable-development/'
    },
    {
      title: 'ثبت‌نام وبینار دوم',
      description: 'در وبینار «جایگاه معمار در فرایند طراحی پایدار» بررسی می‌کنیم که معمار چگونه می‌تواند نیازهای کاربران و نظر تیم‌های تخصصی را از مراحل اولیه وارد تصمیم‌های طراحی کند. زمان برگزاری پنجشنبه ۱۹ آذر ۱۴۰۵، ساعت ۱۷ تا ۱۸ به وقت تهران است.',
      label: 'ثبت‌نام در وبینار دوم',
      url: 'https://nexonest.com/events/'
    },
    {
      title: 'نظرسنجی وبینار اول',
      description: 'اگر وبینار اول را دیدید یا برای شرکت در آن ثبت‌نام کردید، خوشحال می‌شویم تجربه‌تان را با ما در میان بگذارید. پاسخ‌های شما به بهبود محتوا، شیوهٔ ارائه و برگزاری نشست‌های بعدی کمک می‌کند.',
      label: 'پاسخ به فرم نظرسنجی',
      url: 'https://docs.google.com/forms/d/e/1FAIpQLScE-yvwVLW76lDS5HSaGthfNkEkGeRdIrTbS2ezw8kGdNLfwg/viewform'
    }
  ];
  const signature = 'تیم نکسونست و انجمن علمی معماری انرژی دانشگاه هنر';
  const telegramUrl = 'https://t.me/nexonest_admin';
  const contactLabel = 'سؤال دارید؟ در تلگرام با ما در تماس باشید';
  const unsubscribeUrl = subscription ? newsletterUnsubscribeUrl_(subscription) : '';
  const plain = [
    'سلام و وقت بخیر،',
    ...sections.map(section => [section.title, section.description, section.url].join('\n')),
    contactLabel + '\n' + telegramUrl,
    signature,
    unsubscribeUrl && 'لغو عضویت در خبرنامه\n' + unsubscribeUrl
  ].filter(Boolean).join('\n\n');
  const blocks = sections.map(section =>
    '<tr><td style="padding:20px 24px;border-top:1px solid #c9dcd5">' +
    '<h2 style="margin:0 0 8px;color:#213b34;font-size:19px">' + nbEscape_(section.title) + '</h2>' +
    '<p style="margin:0 0 14px;font-size:16px;line-height:2">' + nbEscape_(section.description) + '</p>' +
    '<a style="display:inline-block;background:#28584a;color:#fff;padding:8px 14px;border-radius:4px;text-decoration:none" href="' +
    nbEscape_(section.url) + '">' + nbEscape_(section.label) + '</a></td></tr>'
  ).join('');
  const unsubscribe = unsubscribeUrl ?
    '<p style="font-size:13px;margin:12px 0 0"><a style="color:#28584a" href="' +
    nbEscape_(unsubscribeUrl) + '">لغو عضویت در خبرنامه</a></p>' : '';
  const html = '<style>@font-face{font-family:Vazir;src:url(https://nexonest.com/assets/fonts/Vazir-Regular.woff2) format("woff2");font-weight:400}' +
    '@font-face{font-family:Vazir;src:url(https://nexonest.com/assets/fonts/Vazir-Bold.woff2) format("woff2");font-weight:700}</style>' +
    '<div lang="fa" dir="rtl" style="background:#e8f1f0;padding:16px;color:#263732">' +
    '<table dir="rtl" role="presentation" width="100%" cellspacing="0" cellpadding="0" align="center" style="max-width:620px;background:#f7faf9;text-align:right;font-family:Vazir,Tahoma,Arial,sans-serif;font-size:16px;line-height:2">' +
    '<tr><td style="padding:20px 24px;background:#d9ebe4">' +
    '<img src="cid:nexonestLogo" width="64" height="64" alt="NexoNest" style="display:block;margin:0 0 8px">' +
    '<h1 style="font-size:23px;line-height:1.55;margin:0">وبینارهای نکسونست</h1></td></tr>' +
    '<tr><td style="padding:16px 24px">سلام و وقت بخیر،</td></tr>' + blocks +
    '<tr><td style="padding:20px 24px;border-top:1px solid #c9dcd5">' +
    '<p style="margin:0 0 14px"><a style="display:inline-block;border:1px solid #28584a;color:#28584a;padding:6px 12px;border-radius:4px;text-decoration:none" href="' +
    nbEscape_(telegramUrl) + '">' + nbEscape_(contactLabel) + '</a></p>' + nbEscape_(signature) +
    unsubscribe + '</td></tr></table></div>';
  const logo = Utilities.newBlob(Utilities.base64Decode(NEXONEST_NEWSLETTER_LOGO_PNG), 'image/png', 'nexonest-logo.png');
  MailApp.sendEmail({ to: email, subject: subject, body: plain, htmlBody: html, name: 'NexoNest',
    inlineImages: { nexonestLogo: logo } });
}

// A 128 px PNG rendering of assets/logo.svg for email clients.
const NEXONEST_NEWSLETTER_LOGO_PNG =
  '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' +
  'APwNi4T+6YHFip8AAAAASUVORK5CYII=';
