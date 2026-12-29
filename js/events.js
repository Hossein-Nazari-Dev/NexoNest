(() => {
  const form=document.querySelector('#event-form');
  if(!form)return;
  const status=document.querySelector('#form-status'),button=form.querySelector('button');
  const endpoint=document.querySelector('meta[name="webinar-endpoint"]').content;
  const eventId=document.querySelector('meta[name="event-id"]').content;
  const requested=new URLSearchParams(location.search).get('event');
  if(requested && requested!==eventId){form.hidden=true;status.textContent='ثبت‌نامِ این لینک برای رویداد جاری نیست. برای اطلاع از رویداد قبلی با ما تماس بگیرید.';return;}
  const validationMessages = {
    fullName: ['اسم و فامیلت رو به فارسی بنویس', 'اسم و فامیلت رو به فارسی بنویس'],
    email: ['ایمیلت رو وارد کن.', 'یه بار دیگه ایمیلت رو چک کن. با حروف انگلیسی و مثل ⁦name@example.com⁩ بنویسش.'],
    phone: ['شماره تماست رو وارد کن.', 'شماره رو با ۷ تا ۱۵ رقم انگلیسی و بدون فاصله بنویس. برای شمارهٔ بین‌المللی، کد کشور رو با + شروع کن.'],
    consent: ['برای ادامه، دریافت ایمیل‌های همین وبینار رو تأیید کن.']
  };
  const allowedWhileTyping = {
    fullName: /^(?:(?=\p{Script_Extensions=Arabic})[\p{L}\p{M}]|[ ‌‍])*$/u,
    email: /^[A-Za-z0-9!#$%&'*+=?^_~\/\x60\x7b\x7c\x7d.@-]*$/,
    phone: /^\+?[0-9]*$/
  };
  const validationFields = Object.entries(validationMessages).map(([name, messages]) => {
    const field = form.elements[name];
    const feedback = document.createElement('p');
    feedback.id = name + '-error';
    feedback.className = 'field-error';
    feedback.setAttribute('aria-live', 'polite');
    const anchor = field.type === 'checkbox' ? field.closest('label') : field;
    anchor.after(feedback);
    const description = field.getAttribute('aria-describedby');
    field.setAttribute('aria-describedby', [description, feedback.id].filter(Boolean).join(' '));

    const showError = message => {
      if (feedback.textContent !== message) feedback.textContent = message;
      if (message) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
      return !message;
    };

    const validateTyping = () => {
      const allowed = allowedWhileTyping[name];
      showError(allowed && !allowed.test(field.value) ? messages[1] : '');
    };
    field.addEventListener('input', event => {
      if (!event.isComposing) validateTyping();
    });
    field.addEventListener('compositionend', validateTyping);
    field.addEventListener('change', validateTyping);
    return {field, validate: () => showError(
      field.validity.valid ? '' : messages[field.validity.valueMissing ? 0 : 1]
    )};
  });
  form.noValidate = true;
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (button.disabled) return;
    const invalid = validationFields.filter(({validate}) => !validate());
    if (invalid.length) {
      invalid[0].field.focus();
      return;
    }
    const fields=new FormData(form);
    const data={eventId,consentVersion:'webinar-prereg-v1',fullName:String(fields.get('fullName')||'').trim(),email:String(fields.get('email')||'').trim(),consent:fields.get('consent')==='on',phone:String(fields.get('phone')||'').trim(),educationLevel:String(fields.get('educationLevel')||''),occupation:String(fields.get('occupation')||''),sustainabilityFamiliarity:String(fields.get('sustainabilityFamiliarity')||''),newsletterConsent:fields.get('newsletterConsent')==='on',website:String(fields.get('website')||'')};
    button.disabled=true;status.dataset.state='pending';status.textContent='در حال ثبت‌نام…';
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
    try{
      const response=await fetch(endpoint,{method:'POST',mode:'cors',credentials:'omit',signal:controller.signal,headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:new URLSearchParams({service:'webinar',payload:JSON.stringify(data)})});
      if(!response.ok)throw new Error('unconfirmed');
      const result=await response.json();
      if(result.ok!==true){status.dataset.state='error';status.textContent=result.error||'درخواست ثبت نشد؛ کمی بعد دوباره تلاش کنید.';return;}
      if(!['pending-confirmation','already-confirmed'].includes(result.status))throw new Error('unconfirmed');
      status.dataset.state='success';
      status.textContent=result.status==='already-confirmed'?'ثبت‌نام این ایمیل قبلاً تأیید شده است. لینک ورود به وبینار به همین ایمیل ارسال می‌شود.':['unknown','sending'].includes(result.mailState)?'درخواست ذخیره شد، اما ارسال ایمیل قطعی نیست. صندوق ورودی و Spam را بررسی کنید؛ اگر ایمیلی نرسید با ما تماس بگیرید.':'برای تکمیل ثبت‌نام، ایمیل تأیید را باز کنید و روی لینک تأیید بزنید. اگر ایمیل را نمی‌بینید، پوشهٔ هرزنامه (Spam) را هم بررسی کنید.';
      if(data.newsletterConsent){
        const newsletterController=new AbortController(),newsletterTimer=setTimeout(()=>newsletterController.abort(),30000);
        try{
          const newsletterResponse=await fetch(endpoint,{method:'POST',mode:'cors',credentials:'omit',signal:newsletterController.signal,headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:new URLSearchParams({payload:JSON.stringify({action:'newsletter_subscribe',email:data.email,fullName:data.fullName,occupation:data.occupation,educationLevel:data.educationLevel,consent:true,source:'nexonest.com/events/?event='+eventId,interests:['Sustainability']})})});
          if(!newsletterResponse.ok)throw new Error('newsletter-unconfirmed');
          const newsletterResult=await newsletterResponse.json();
          if(newsletterResult.ok!==true || !['pending-confirmation','already-subscribed'].includes(newsletterResult.status))throw new Error('newsletter-unconfirmed');
          status.textContent+=newsletterResult.status==='already-subscribed'?' این ایمیل از قبل عضو خبرنامه است.':' برای عضویت خبرنامه هم یک لینک تأییدِ جدا درخواست شد؛ آن ایمیل را نیز تأیید کن.';
        }catch(error){status.textContent+=' نتیجهٔ درخواست خبرنامه مشخص نیست؛ وضعیت ثبت‌نام وبینار مستقل است. برای خبرنامه ایمیل را بررسی کن یا بعداً از صفحهٔ خبرنامه اقدام کن.';}
        finally{clearTimeout(newsletterTimer);}
      }

    }catch(error){status.dataset.state='error';status.textContent='نتیجهٔ درخواست مشخص نیست؛ ممکن است ثبت شده باشد. قبل از تلاش دوباره ایمیل و Spam را بررسی کن. اطلاعات فرم حفظ شده است.';}
    finally{clearTimeout(timer);button.disabled=false;}
  });
  button.disabled=false;
})();
