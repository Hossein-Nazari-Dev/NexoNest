const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

let clock, tables, sent, properties, quota, mailFailure, owner, locked;
class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [clock])); }
  static now() { return clock; }
}
class Sheet {
  constructor(headers) { this.rows = headers ? [headers] : []; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(...this.rows.map(row => row.length)); }
  appendRow(row) { this.rows.push([...row]); }
  setFrozenRows() {}
  getRange(row, column, height = 1, width = 1) {
    const read = () => Array.from({length: height}, (_, i) => Array.from({length: width}, (_, j) => this.rows[row - 1 + i]?.[column - 1 + j] ?? ''));
    const write = values => values.forEach((cells, i) => cells.forEach((value, j) => {
      this.rows[row - 1 + i] ||= [];
      this.rows[row - 1 + i][column - 1 + j] = value;
    }));
    return { getValues: read, getDisplayValues: () => read().map(cells => cells.map(String)), getValue: () => read()[0][0],
      setValues: write, setValue: value => write([[value]]), clearContent: () => write([['']]) };
  }
}
const book = {getSheetByName: name => tables[name], insertSheet: name => (tables[name] = new Sheet())};
const ctx = vm.createContext({ console: {log() {}, error() {}}, Date: TestDate,
  LockService: {getScriptLock: () => ({tryLock: () => !locked, waitLock() {}, releaseLock() {}})},
  SpreadsheetApp: {getActiveSpreadsheet: () => book, flush() {}},
  PropertiesService: {getScriptProperties: () => ({getProperty: key => properties[key], setProperty: (key, value) => {properties[key] = value;}})},
  Session: {getActiveUser: () => ({getEmail: () => owner}), getEffectiveUser: () => ({getEmail: () => owner})},
  Utilities: {getUuid: crypto.randomUUID, DigestAlgorithm: {SHA_256: 'sha256'}, Charset: {UTF_8: 'utf8'},
    computeDigest: (_, value) => [...crypto.createHash('sha256').update(value).digest()],
    computeHmacSha256Signature: (value, key) => [...crypto.createHmac('sha256', key).update(value).digest()],
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
    base64Decode: value => [...Buffer.from(value, 'base64')], newBlob: (bytes, mimeType, name) => ({bytes, mimeType, name})},
  MailApp: {getRemainingDailyQuota: () => quota, sendEmail: mail => {sent.push(mail); if (mailFailure) throw Error('unknown provider result');}},
  ScriptApp: {getService: () => ({getUrl: () => 'https://script.example/exec'})},
  ContentService: {MimeType: {JSON: 'json'}, createTextOutput: value => ({setMimeType: () => JSON.parse(value)})},
  HtmlService: {createHtmlOutput: html => html}
});
for (const file of ['Code.gs', 'PublicEmail.gs', 'GameClubEmail.gs', 'LicensingProfile.gs', 'Licensing.gs', 'LicensingGateway.gs', 'LicensingProducts.gs', 'Webinars.gs', 'NewsletterDelivery.gs'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../integrations/google-apps-script', file), 'utf8'), ctx, {filename: file});
function reset() {
  clock = Date.UTC(2026, 9, 18); quota = 100; mailFailure = false; locked = false;
  owner = 'nexonest.contact@gmail.com'; properties = {}; sent = [];
  tables = Object.fromEntries(['Users', 'ProductSubscriptions', 'NexoBreak', 'Newsletter'].map(name => [name, new Sheet([])]));
  tables.Newsletter.rows[0] = ['ConsentId','UserId','EmailAtConsent','ConsentVersion','ConsentedAt','Status','UnsubscribedAt','Source','EducationLevel','FieldOfStudy','Occupation','Organization','Interests','CurrentExploration','Token','ConfirmedAt','SubmittedAt'];
}
const signup = {fullName: 'Test reader', email: 'reader@example.com', consent: true, interests: ['Research'], occupation: 'Designer', educationLevel: 'Master'};
const game = {displayName: 'Player', email: 'player@example.com', consent: true};
const post = data => ctx.doPost({parameter: {payload: JSON.stringify(data)}});
const record = () => tables.Newsletter.rows[1];
const code = () => sent.at(-1).body.match(/code is (\d{6})/)[1];
let count = 0;
function test(name, fn) { reset(); fn(); count++; console.log('PASS ' + name); }

test('new Game Club account requires mailbox verification without writes', () => {
  assert.equal(post({...game, action: 'nexobreak_join'}).ok, false);
  assert.equal(tables.Users.rows.length, 1);
});
test('verified join and restore; email alone cannot rotate the token', () => {
  assert.equal(post({...game, action: 'nexobreak_request_code'}).ok, true);
  const joined = post({...game, code: code(), action: 'nexobreak_join'});
  assert.equal(joined.ok, true);
  const before = JSON.stringify(tables.NexoBreak.rows);
  assert.equal(post({...game, action: 'nexobreak_join'}).ok, false);
  assert.equal(JSON.stringify(tables.NexoBreak.rows), before);
  assert.equal(post({action: 'nexobreak_sync', userId: joined.userId, accessToken: joined.accessToken, highScore: 9}).ok, true);
  clock += 60001;
  post({...game, action: 'nexobreak_request_code'});
  const restored = post({...game, code: code(), action: 'nexobreak_join'});
  assert.equal(restored.userId, joined.userId);
  assert.notEqual(restored.accessToken, joined.accessToken);
  assert.equal(post({action: 'nexobreak_sync', userId: joined.userId, accessToken: joined.accessToken}).ok, false);
});
test('Game Club codes expire, reject replay, and bound guesses', () => {
  post({...game, action: 'nexobreak_request_code'});
  const valid = code();
  for (let i = 0; i < 5; i++) assert.equal(post({...game, action: 'nexobreak_join', code: 'invalid'}).ok, false);
  assert.equal(post({...game, action: 'nexobreak_join', code: valid}).ok, false);
  clock += 600001;
  post({...game, action: 'nexobreak_request_code'});
  clock += 600001;
  assert.equal(post({...game, action: 'nexobreak_join', code: code()}).ok, false);
});
test('code resend does not invalidate a still-valid challenge', () => {
  post({...game, action: 'nexobreak_request_code'});
  const valid = code(); clock += 60001;
  assert.equal(post({...game, action: 'nexobreak_request_code'}).ok, false);
  assert.equal(sent.length, 1);
  assert.equal(post({...game, action: 'nexobreak_join', code: valid}).ok, true);
  assert.equal(post({...game, action: 'nexobreak_join', code: valid}).ok, false);
});
test('pending newsletter retry preserves token, consent, timestamp and demographics', () => {
  assert.equal(post(signup).ok, true);
  const before = [...record()];
  assert.equal(post(signup).ok, false);
  clock += 60001;
  assert.equal(post({...signup, fullName: 'Attacker', interests: ['Other']}).ok, true);
  assert.deepEqual(record(), before);
  assert.equal(sent.length, 2);
  assert.match(ctx.doGet({parameter: {confirm: record()[14]}}), /Subscription confirmed/);
  assert.equal(record()[5], 'subscribed');
  assert.equal(post(signup).status, 'already-subscribed');
  assert.equal(sent.length, 2);
});
test('expired newsletter token is renewed in place', () => {
  post(signup); const old = record()[14]; clock += 8 * 86400000;
  assert.equal(post(signup).ok, true);
  assert.equal(tables.Newsletter.rows.length, 2);
  assert.notEqual(record()[14], old);
  assert.match(ctx.doGet({parameter: {confirm: old}}), /Link not found/);
});
test('public email uses available Google quota without application daily caps', () => {
  properties.PUBLIC_EMAIL_DAILY_LIMIT = '3';
  properties.NEWSLETTER_EMAIL_RESERVE = '20';
  quota = 1;
  for (let i = 0; i < 4; i++) {
    assert.equal(post(signup).ok, true);
    clock += 60001;
  }
  assert.equal(post({...signup, email: 'other@example.com'}).ok, true);
  quota = 0;
  assert.equal(post({...signup, email: 'new@example.com'}).ok, false);
  assert.equal(sent.length, 5);
});
test('uncertain mail outcome retains pending token and prevents immediate resend', () => {
  mailFailure = true;
  assert.equal(post(signup).ok, false);
  const token = record()[14];
  mailFailure = false;
  assert.equal(post(signup).ok, false);
  assert.equal(record()[14], token);
  assert.equal(sent.length, 1);
});
test('Gmail aliases share the mailbox sending limit', () => {
  assert.equal(post({...signup, email: 'test.reader+one@gmail.com'}).ok, true);
  assert.equal(post({...signup, email: 'testreader+two@googlemail.com'}).ok, false);
  assert.equal(sent.length, 1);
});
test('unsubscribe GET is read-only; signed POST cancels and prevents later confirmation', () => {
  post(signup); const token = record()[14];
  const url = new URL(ctx.newsletterUnsubscribeUrl_(record()));
  const parameters = Object.fromEntries(url.searchParams);
  assert.match(ctx.doGet({parameter: parameters}), /<form/);
  assert.equal(record()[5], 'pending');
  assert.match(ctx.doGet({parameter: {...parameters, signature: 'forged'}}), /Invalid link/);
  assert.match(ctx.doPost({parameter: {...parameters, action: 'newsletter_unsubscribe'}}), /Unsubscribed/);
  assert.equal(record()[5], 'unsubscribed');
  assert.ok(record()[6]);
  assert.equal(record()[14], '');
  assert.match(ctx.doGet({parameter: {confirm: token}}), /Link not found/);
});
test('desktop profile cannot override an unsubscribe; campaign skips it', () => {
  post(signup); record()[5] = 'unsubscribed';
  ctx.licenseNewsletterConsent_(signup.email, 'Reader', clock);
  assert.equal(record()[5], 'unsubscribed');
  assert.equal(ctx.sendNewsletterBatch_('test-campaign'), 0);
  assert.equal(sent.length, 1);
});
test('unsubscribe retries are safe; fresh consent rejects an old preference link', () => {
  post(signup);
  const parameters = {...Object.fromEntries(new URL(ctx.newsletterUnsubscribeUrl_(record())).searchParams), action: 'newsletter_unsubscribe'};
  ctx.doPost({parameter: parameters});
  assert.match(ctx.doPost({parameter: parameters}), /Unsubscribed/);
  clock += 60001;
  post(signup);
  assert.equal(record()[5], 'pending');
  assert.match(ctx.doPost({parameter: parameters}), /Link not found/);
  assert.equal(record()[5], 'pending');
});
test('campaign and confirmation mail contain signed unsubscribe links in both bodies', () => {
  post(signup);
  assert.match(sent[0].body, /unsubscribe=/);
  assert.match(sent[0].htmlBody, /Cancel request \/ unsubscribe/);
  record()[5] = 'subscribed';
  assert.equal(ctx.sendNewsletterBatch_('test-campaign'), 1);
  assert.match(sent[1].body, /Unsubscribe: https:/);
  assert.match(sent[1].htmlBody, />Unsubscribe</);
  assert.equal(ctx.sendNewsletterBatch_('test-campaign'), 0);
});
test('webinar follow-up merges confirmed registrants with newsletter subscribers and preserves prior sends', () => {
  const event = 'sustainable-development-introduction';
  const consent = 'webinar-prereg-v1';
  const webinar = tables.WebinarRegistrations = new Sheet(vm.runInContext('WEBINAR_HEADERS', ctx));
  const register = (email, eventId = event, status = 'confirmed', consentVersion = consent) =>
    webinar.appendRow(['id', eventId, email, 'Reader', consentVersion, status]);
  const subscribe = (email, status, id) => tables.Newsletter.appendRow([id, '', email, '', '', status]);
  subscribe('reader@example.com', 'subscribed', 'reader-consent');
  subscribe('prior@example.com', 'subscribed', 'prior-consent');
  subscribe('optout@example.com', 'unsubscribed', 'optout-consent');
  ctx.licensePut_('NewsletterDeliveries', ctx.licenseHash_('sustainable-design-webinars-2026-12:prior@example.com'), { status: 'sent' });
  register('READER@example.com');
  register('webinar@example.com');
  register('optout@example.com');
  register('pending@example.com', event, 'pending');
  register('no-consent@example.com', event, 'confirmed', '');
  register('webinar-two@example.com', 'architect-sustainable-design');
  assert.equal(ctx.sendSustainableDesignWebinarNewsletter(), 2);
  assert.deepEqual(sent.map(mail => mail.to), ['reader@example.com', 'webinar@example.com']);
  assert.match(sent[0].body, /unsubscribe=/);
  assert.doesNotMatch(sent[1].body, /unsubscribe=/);
  for (const mail of sent) {
    assert.match(mail.body, /https:\/\/t\.me\/nexonest_admin/);
    assert.match(mail.htmlBody, /cid:nexonestLogo/);
    assert.match(mail.htmlBody, /font-family:Vazir,Tahoma/);
    assert.equal(Buffer.from(mail.inlineImages.nexonestLogo.bytes).subarray(1, 4).toString(), 'PNG');
  }
  assert.equal(ctx.sendSustainableDesignWebinarNewsletter(), 0);
});
test('Webinar 03 invitation uses only unique webinar registration addresses across events and statuses', () => {
  tables.Newsletter.appendRow(['newsletter-only', '', 'newsletter-only@example.com', '', '', 'subscribed']);
  ctx.licensePut_('NewsletterDeliveries', ctx.licenseHash_('webinar-03-join-2026-12-25:prior@example.com'), { status: 'sent' });
  const webinar = tables.WebinarRegistrations = new Sheet(vm.runInContext('WEBINAR_HEADERS', ctx));
  const register = (email, event, status) => webinar.appendRow(['id', event, email, 'Reader', 'webinar-prereg-v1', status]);
  register('reader@example.com', 'computational-thinking', 'confirmed');
  register(' READER@example.com ', 'sustainable-development-introduction', 'pending');
  register('pending@example.com', 'architect-sustainable-design', 'pending');
  register('older@example.com', 'sustainable-development-introduction', 'confirmed');
  register('unclassified@example.com', '', '');
  register('prior@example.com', 'computational-thinking', 'pending');
  register('invalid', '', '');
  register('a,b@example.com', '', '');
  register('', '', '');
  assert.equal(ctx.sendComputationalThinkingWebinarNewsletter(), 4);
  assert.deepEqual(sent.map(mail => mail.to), ['reader@example.com', 'pending@example.com', 'older@example.com', 'unclassified@example.com']);
  assert.match(sent[0].body, /https:\/\/lms\.art\.ac\.ir\/bbb\/OnlineSession\/125/);
  assert.match(sent[0].htmlBody, /href="https:\/\/lms\.art\.ac\.ir\/bbb\/OnlineSession\/125"/);
  assert.match(sent[0].htmlBody, /computational-thinking\/poster\.png/);
  assert.doesNotMatch(sent[0].htmlBody, /unsubscribe=/);
  assert.match(sent[0].htmlBody, /cid:nexonestLogo/);
  assert.match(sent[0].body, /تفکر محاسباتی/);
  assert.equal(Buffer.from(sent[0].inlineImages.nexonestLogo.bytes).subarray(1, 4).toString(), 'PNG');
  assert.equal(ctx.sendComputationalThinkingWebinarNewsletter(), 0);
});
test('Webinar 03 recipient source fails closed for a missing tab or email header', () => {
  assert.throws(() => ctx.sendComputationalThinkingWebinarNewsletter(), /tab or headers missing/);
  tables.WebinarRegistrations = new Sheet(['NotEmail']);
  assert.throws(() => ctx.sendComputationalThinkingWebinarNewsletter(), /email column missing/);
  assert.equal(sent.length, 0);
});
test('invalid/oversized/unknown requests and lock contention fail closed', () => {
  for (const data of [null, [], {...signup, action: 'typo'}, {...signup, fullName: 'x'.repeat(13000)}])
    assert.equal(post(data).ok, false);
  locked = true;
  assert.equal(post(signup).ok, false);
  assert.equal(sent.length, 0);
});

test('email and explicit consent suffice; optional profile fields stay empty', () => {
  assert.equal(post({email: 'minimal@example.com', consent: true}).status, 'pending-confirmation');
  assert.equal(record()[2], 'minimal@example.com');
  assert.deepEqual(record().slice(8, 14), ['', '', '', '', '', '']);
  assert.match(sent[0].htmlBody, /Hello there,/);
  assert.equal(record()[5], 'pending');
  assert.match(ctx.doGet({parameter: {confirm: record()[14]}}), /Subscription confirmed/);
});

test('minimal signup preserves an existing product display name and validates optional types', () => {
  tables.Users.rows.push(['usr_existing', '', 'reader@example.com', 'Existing reader', clock, clock, 'active']);
  assert.equal(post({email: 'reader@example.com', consent: true}).ok, true);
  assert.equal(tables.Users.rows[1][3], 'Existing reader');
  for (const data of [{email: 'bad'}, {email: 'valid@example.com'},
    {email: 'valid@example.com', consent: true, interests: 'Research'},
    {email: 'valid@example.com', consent: true, occupation: {role: 'Designer'}}])
    assert.equal(post(data).ok, false);
  assert.equal(sent.length, 1);
});

test('legacy counters preserve the one-minute mailbox cooldown', () => {
  ctx.reservePublicMail_('newsletter', 'boundary@example.com');
  clock += 59999;
  assert.throws(() => ctx.reservePublicMail_('newsletter', 'boundary@example.com'), /one minute/);
  clock++;
  ctx.reservePublicMail_('newsletter', 'boundary@example.com');
  assert.equal(ctx.publicEmailState_('mail:global'), null);
});
console.log(`${count} public email checks passed. No external calls or real email.`);
