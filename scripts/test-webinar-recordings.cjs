const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('js/webinar-recordings.js');
const deadline = Date.parse('2027-01-01T00:00:00+03:30');
let now = deadline - 1;
let callback;
const standard = { hidden: false };
const offer = { hidden: true };
const date = {};
const selectors = {
  '[data-recording-standard]': standard,
  '[data-recording-offer]': offer,
  '[data-recording-deadline]': date
};
const events = {};
class MockDate extends Date { static now() { return now; } }
vm.runInNewContext(source, {
  Date: MockDate, Intl,
  document: { querySelector: key => selectors[key], addEventListener: (key, fn) => { events[key] = fn; } },
  window: { addEventListener: (key, fn) => { events[key] = fn; } },
  setTimeout: fn => { callback = fn; return 1; },
  clearTimeout: () => { callback = undefined; }
});
assert.equal(standard.hidden, true);
assert.equal(offer.hidden, false);
assert.equal(date.textContent, '1 January 2027, 00:00');
assert.equal(date.dateTime, '2027-01-01T00:00:00+03:30');
now = deadline;
callback();
assert.equal(standard.hidden, false);
assert.equal(offer.hidden, true);
assert.equal(callback, undefined);
events.pageshow();
assert.equal(offer.hidden, true);
events.visibilitychange();
assert.equal(standard.hidden, false);

let reference;
for (const slug of ['sustainable-development', 'architect-sustainable-design', 'computational-thinking']) {
  const html = read(`events/${slug}/index.html`);
  const section = html.match(/<section class="section recording-package"[\s\S]*?<\/section>/)?.[0];
  assert.ok(section, slug);
  assert.match(section, /data-recording-offer hidden/);
  assert.match(section, /<del[^>]*>550,000 tomans<\/del>/);
  assert.match(section, /275,000 tomans/);
  assert.match(section, /not required to attend Webinar 04/);
  assert.match(section, /https:\/\/t\.me\/nexonest_admin/);
  assert.match(html, /src="\.\.\/\.\.\/js\/webinar-recordings\.js\?[^\"]+" defer/);
  if (reference) assert.equal(section, reference);
  reference = section;
}
console.log('PASS: identical archive offers, valid contact, and automatic expiry at Tehran deadline.');
