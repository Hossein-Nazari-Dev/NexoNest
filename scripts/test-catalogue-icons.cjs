const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const catalogue = JSON.parse(read('data/projects-brief.json')).projects;
const source = read('js/project-page.js');
const context = vm.createContext({window: {}, URL});
vm.runInContext(source.slice(0, source.indexOf('function renderProjectPage(')), context, {timeout: 1000});
const origin = 'https://nexonest.com/';
let editorial = 0;
let standalone = 0;

for (const record of catalogue) {
  const file = record.url.endsWith('/') ? `${record.url}index.html` : record.url;
  const html = read(file);
  const page = new URL(file, origin);
  const expected = new URL(record.icon, origin).href;
  assert(fs.existsSync(path.join(root, new URL(expected).pathname)), `Missing icon: ${file}`);
  const favicons = [...html.matchAll(/<link\b[^>]*rel="icon"[^>]*href="([^"]+)"[^>]*>/g)];
  assert.equal(favicons.length, 1, `Expected one favicon: ${file}`);
  assert.equal(new URL(favicons[0][1], page).href, expected, `Favicon: ${file}`);
  const id = html.match(/data-project="([^"]+)"/)?.[1];
  let visibleIcon;
  if (id) {
    context.projectId = id;
    const markup = vm.runInContext('renderIcon(PROJECT_PAGE_DATA[projectId])', context);
    visibleIcon = markup.match(/<img\b[^>]*src="([^"]+)"[^>]*class="project-icon"/)?.[1];
    editorial++;
  } else {
    visibleIcon = html.match(/<a\b[^>]*class="brand"[^>]*>\s*<img\b[^>]*src="([^"]+)"/)?.[1];
    standalone++;
  }
  assert(visibleIcon, `Missing visible page icon: ${file}`);
  assert.equal(new URL(visibleIcon, page).href, expected, `Page icon: ${file}`);
}
console.log(`Catalogue icon contract verified: ${editorial} editorial and ${standalone} standalone pages.`);
