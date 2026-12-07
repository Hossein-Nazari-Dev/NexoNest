// Quota-aware campaign delivery; existing newsletter records remain in Code.gs.
function sendNewsletterBatch_(campaign, sendEmail = sendNexoBreakCampaignEmail_, addRecipients) {
  licenseAdmin_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return 0;
  try {
    const sheet = sheet_(NEWSLETTER);
    if (sheet.getLastRow() < 1) return 0;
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
    if (addRecipients) addRecipients(recipients, unsubscribed);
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
