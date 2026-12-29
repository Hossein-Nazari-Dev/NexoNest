const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const origin = 'https://nexonest.com';
const defaultCover = `${origin}/assets/social-cover.png`;
const defaultAlt = 'NexoNest - Computational Design, Tools, Research';
const dedicatedCovers = new Map([
  ['events/index.html', '/assets/webinars/climatic-form-finding/poster.jpg'],
  ['events/sustainable-development/index.html', '/assets/webinars/sustainable-development/webinar-01-cover-art.png'],
  ['events/architect-sustainable-design/index.html', '/assets/webinars/architect-sustainable-design/webinar-02-cover-lines.png'],
  ['events/computational-thinking/index.html', '/assets/webinars/computational-thinking/poster.png'],
  ['projects-pages/nexoSolve.html', '/assets/images/projects/nexosolve/study-running-dark.png'],
  ['projects-pages/nexoPider.html', '/assets/images/projects/nexopider/podnet.png'],
  ['projects-pages/galago.html', '/assets/images/projects/galago/visibility-plan.png'],
  ['galago-wiki.html', '/assets/images/projects/galago/visibility-plan.png'],
]);

const png = fs.readFileSync(path.join(root, 'assets/social-cover.png'));
assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
assert.equal(png.readUInt32BE(16), 1731);
assert.equal(png.readUInt32BE(20), 909);

const routes = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)]
  .map(([, url]) => new URL(url).pathname.slice(1))
  .map(route => !route || route.endsWith('/') ? `${route}index.html` : route);
for (const file of dedicatedCovers.keys()) assert(routes.includes(file), `Missing route: ${file}`);

function value(html, attribute, name) {
  const tags = [...html.matchAll(new RegExp(`<meta\\s+${attribute}="${name}" content="([^"]+)"`, 'g'))];
  assert.equal(tags.length, 1, `Expected one ${name} tag`);
  return tags[0][1];
}

for (const file of routes) {
  const html = read(file);
  const dedicated = dedicatedCovers.get(file);
  const cover = dedicated ? origin + dedicated : defaultCover;
  assert.equal(value(html, 'property', 'og:image'), cover, file);
  assert.equal(value(html, 'name', 'twitter:image'), cover, file);
  assert.equal(value(html, 'name', 'twitter:card'), dedicated ? 'summary' : 'summary_large_image', file);
  const alt = value(html, 'property', 'og:image:alt');
  if (!dedicated) assert.equal(alt, defaultAlt, file);
  assert.equal(value(html, 'name', 'twitter:image:alt'), alt, file);
  assert(fs.existsSync(path.join(root, new URL(cover).pathname)), file);
}
console.log(`Social covers verified: ${routes.length - dedicatedCovers.size} defaults, ${dedicatedCovers.size} dedicated covers.`);
