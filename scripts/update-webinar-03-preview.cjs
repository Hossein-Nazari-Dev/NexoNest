// Render the campaign's actual message builder without Apps Script services or recipients.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = vm.createContext({});
for (const name of ['Code.gs', 'NewsletterDelivery.gs']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'integrations/google-apps-script', name), 'utf8'), context, {filename: name});
}
const html = context.computationalThinkingWebinarMessage_('preview@example.invalid').htmlBody
  .replaceAll('https://nexonest.com/assets/', '../assets/')
  .replace('cid:nexonestLogo', 'data:image/png;base64,' + vm.runInContext('NEXONEST_NEWSLETTER_LOGO_PNG', context));
fs.writeFileSync(path.join(root, 'work/webinar-03-email-preview.html'), html, 'utf8');
