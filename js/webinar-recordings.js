(() => {
  // Shared calendar deadline for all three archive pages; Tehran is UTC+03:30.
  const deadline = '2026-12-30T00:00:00+03:30';
  const expiresAt = Date.parse(deadline);
  const standard = document.querySelector('[data-recording-standard]');
  const offer = document.querySelector('[data-recording-offer]');
  const date = document.querySelector('[data-recording-deadline]');
  if (!standard || !offer || !date) return;

  const lastDay = new Date(expiresAt - 1);
  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran', day: 'numeric', month: 'long', year: 'numeric'
  }).format(lastDay);
  date.dateTime = deadline;
  date.textContent = `the end of ${dateLabel}`;

  let timer;
  function update() {
    clearTimeout(timer);
    const remaining = expiresAt - Date.now();
    const active = remaining > 0;
    standard.hidden = active;
    offer.hidden = !active;
    if (active) timer = setTimeout(update, Math.min(remaining, 60_000));
  }

  update();
  window.addEventListener('pageshow', update);
  document.addEventListener('visibilitychange', update);
})();
