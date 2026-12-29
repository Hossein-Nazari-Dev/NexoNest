#!/usr/bin/env node
// Generate crawler-visible editorial HTML using the existing browser renderer.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const defaultSocialImage = 'https://nexonest.com/assets/social-cover.png';
const legacyDefaultSocialImage = 'https://nexonest.com/assets/profile-formal-v2.png';
const defaultSocialAlt = 'NexoNest - Computational Design, Tools, Research';
const mode = process.argv[2];
assert(['--write', '--check'].includes(mode), 'Use --write or --check');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('js/project-page.js');
const boundary = source.indexOf('function renderProjectPage(');
const templateStart = source.indexOf('  root.innerHTML = `', boundary);
const templateEnd = source.indexOf('\n  const projectShowcase', templateStart);
assert(boundary > 0 && templateStart > boundary && templateEnd > templateStart, 'Renderer contract changed');
const context = vm.createContext({window: {}, URL});
vm.runInContext(source.slice(0, boundary), context, {timeout: 1000});
const render = source.slice(templateStart, templateEnd).replace('  root.innerHTML = ', '');
let changes = 0;
function save(file, content) {
  if (read(file) === content) return;
  changes++;
  if (mode === '--write') fs.writeFileSync(path.join(root, file), content);
  else console.error(`Stale SEO output: ${file}`);
}
function meta(html, name, content, property = false) {
  const key = property ? 'property' : 'name';
  const tag = `<meta ${key}="${name}" content="${escape(content)}">`;
  const pattern = new RegExp(`<meta\\s+${key}="${name}"[^>]*>`, 'i');
  return pattern.test(html) ? html.replace(pattern, () => tag) : html.replace('</head>', `${tag}\n</head>`);
}
function escape(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;'}[ch]));
}
const files = ['index.html', 'nexonest.html', 'portfolio.html', 'newsletter.html', 'events/index.html', 'events/sustainable-development/index.html', 'events/architect-sustainable-design/index.html', 'events/computational-thinking/index.html',
  'curvadapt-wiki.html', 'nexosolve-wiki.html', 'galago-wiki.html',
  'licenses/nexorhino.html', 'archicast/season-01.html', 'nexorhino/geometry.html', 'education/rhino/what/index.html', 'education/rhino/polysurface-to-extrusion/index.html',
  ...fs.readdirSync(path.join(root, 'projects-pages')).filter(f => f.endsWith('.html')).sort().map(f => `projects-pages/${f}`)];
const urls = [];
const titles = new Set();
const descriptions = new Set();
const catalogue = JSON.parse(read('data/projects-brief.json')).projects;
const cataloguePages = new Map(catalogue.map(project => [
  project.url.endsWith('/') ? `${project.url}index.html` : project.url, project
]));
assert.equal(cataloguePages.size, catalogue.length, 'Duplicate catalogue destinations');

// The grid's icon is the page identity, independent of social and hero artwork.
function syncCatalogueIcon(html, file, record) {
  const site = 'https://nexonest.com/';
  const icon = new URL(record.icon, site);
  assert(icon.origin === new URL(site).origin && icon.pathname.startsWith('/assets/'), `Invalid catalogue icon: ${file}`);
  assert(fs.existsSync(path.join(root, icon.pathname)), `Missing catalogue icon: ${file}`);
  const href = path.posix.relative(path.posix.dirname(file), icon.pathname.slice(1)) + icon.search;
  const type = {'.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp'}[path.extname(icon.pathname).toLowerCase()];
  assert(type, `Unsupported catalogue icon format: ${file}`);
  const favicon = `<link rel="icon" href="${escape(href)}" type="${type}">`;
  const faviconPattern = /<link\b[^>]*\brel="icon"[^>]*>/i;
  html = faviconPattern.test(html) ? html.replace(faviconPattern, () => favicon) : html.replace('</head>', `${favicon}\n</head>`);

  const id = html.match(/data-project="([^"]+)"/)?.[1];
  if (id) {
    context.projectId = id;
    const project = vm.runInContext('PROJECT_PAGE_DATA[projectId]', context);
    assert(project && !project.iconText && project.icon, `Missing editorial image icon: ${file}`);
    assert.equal(new URL(project.icon, new URL(file, site)).href, icon.href, `Editorial icon differs from catalogue: ${file}`);
    assert(project.iconAlt, `Missing editorial icon alt text: ${file}`);
  } else {
    // Standalone pages expose the catalogue icon in the existing brand/navigation link.
    const brand = /(<a\b[^>]*\bclass="brand"[^>]*>\s*<img\b[^>]*\bsrc=")[^"]+("[^>]*>)/g;
    assert.equal([...html.matchAll(brand)].length, 1, `Expected one standalone page icon: ${file}`);
    html = html.replace(brand, (_, before, after) => `${before}${escape(href)}${after}`);
  }
  return html;
}
const productRecords = Object.fromEntries(catalogue.filter(project => project.product).map(project =>
  [project.id, {id: project.id, title: project.title, url: project.url, product: project.product}]));
const productScript = read('js/product-status.js');
const productBlock = /(\/\* product-status-data:start \*\/)[\s\S]*?(\/\* product-status-data:end \*\/)/;
assert(productBlock.test(productScript), 'Missing generated product metadata boundary');
const generatedProductScript = productScript.replace(productBlock, (_, start, end) =>
  `${start}\n${JSON.stringify(productRecords, null, 2).replace(/</g, '\\u003c')}\n${end}`);
vm.runInContext(generatedProductScript, context, {timeout: 1000});
for (const record of Object.values(productRecords)) {
  context.window.NexoNestProductStatus.validate(record);
  context.productId = record.product.editorialId;
  assert(vm.runInContext('Boolean(PROJECT_PAGE_DATA[productId])', context), `Unknown product editorial ID: ${record.id}`);
  const actionUrl = record.product.primaryAction.url;
  if (!/^https?:\/\//i.test(actionUrl)) {
    const target = actionUrl.split(/[?#]/)[0];
    assert(fs.existsSync(path.join(root, target)), `Missing product action: ${record.id}`);
  }
}
save('js/product-status.js', generatedProductScript);
for (const file of files) {
  let html = read(file);
  if (cataloguePages.has(file)) html = syncCatalogueIcon(html, file, cataloguePages.get(file));
  if (file === 'nexonest.html') {
    // Keep direct routes available without JavaScript and while interactive loading recovers.
    const links = catalogue.map(project => {
      assert(project.url && !project.url.startsWith('/') && !project.url.includes('..'), `Invalid catalogue route: ${project.id}`);
      assert(fs.existsSync(path.join(root, project.url)), `Missing catalogue page: ${project.url}`);
      return `                        <li><a href="${escape(project.url)}">${escape(project.title)}</a></li>`;
    }).join('\n');
    const fallback = /(<div\b[^>]*\bid="project-directory"[^>]*>[\s\S]*?<ul>)[\s\S]*?(<\/ul>[\s\S]*?<\/div>)/;
    assert(fallback.test(html), 'Missing catalogue fallback');
    html = html.replace(fallback, (_, open, close) => `${open}\n${links}\n                    ${close}`);
  }
  assert(!/name="robots"[^>]*noindex/i.test(html), `Unexpected index exclusion: ${file}`);
  const url = `https://nexonest.com/${file.replace(/(^|\/)index\.html$/, '$1')}`;
  const canonical = html.match(/rel="canonical" href="([^"]+)"/);
  assert.equal(canonical?.[1], url, `Canonical mismatch: ${file}`);
  urls.push(url);
  const id = html.match(/data-project="([^"]+)"/)?.[1];
  if (id) {
    context.projectId = id;
    vm.runInContext('this.project = PROJECT_PAGE_DATA[projectId]', context);
    assert(context.project, `Unknown project: ${id}`);
    const rendered = vm.runInContext(render, context, {timeout: 1000}).replace(/[ \t]+$/gm, '');
    const marker = '<!-- seo-content:end -->';
    const start = /(<div class="project-content" id="projectPageRoot">)(?:<!-- seo-content:start -->[\s\S]*?<!-- seo-content:end -->|(?:(?!<div)[\s\S])*?)(<\/div>)/;
    assert(start.test(html), `Missing generated root: ${file}`);
    html = html.replace(start, (_, open, close) => `${open}<!-- seo-content:start -->${rendered}${marker}${close}`);
    const data = {'@context':'https://schema.org', '@type':'CreativeWork', name:context.project.title,
      description: context.project.lead.replace(/<[^>]*>/g, '').trim(), url,
      author:{'@type':'Person', name:'Hossein Nazari'},
      isPartOf:{'@type':'WebSite', name:'NexoNest', url:'https://nexonest.com/'}};
    const json = `<script type="application/ld+json" id="projectStructuredData">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
    html = /<script type="application\/ld\+json" id="projectStructuredData">[\s\S]*?<\/script>/.test(html)
      ? html.replace(/<script type="application\/ld\+json" id="projectStructuredData">[\s\S]*?<\/script>/, () => json)
      : html.replace('</head>', `${json}\n</head>`);
  }
  const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
  const description = html.match(/name="description" content="([^"]+)"/)?.[1];
  assert(title && description, `Missing title/description: ${file}`);
  assert(!titles.has(title), `Duplicate search title: ${file}`);
  assert(!descriptions.has(description), `Duplicate search description: ${file}`);
  titles.add(title);
  descriptions.add(description);
  // Existing descriptions are already HTML-escaped; avoid double encoding them.
  const decode = value => value.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
  html = meta(html, 'og:title', decode(title), true);
  html = meta(html, 'og:description', decode(description), true);
  html = meta(html, 'og:url', url, true);
  html = meta(html, 'og:site_name', 'NexoNest', true);
  html = meta(html, 'og:locale', /<html[^>]*lang="fa"/.test(html) ? 'fa_IR' : 'en_US', true);
  if (!/property="og:type"/.test(html)) html = meta(html, 'og:type', 'website', true);
  const image = html.match(/property="og:image" content="([^"]+)"/)?.[1];
  // Preserve page-specific raster covers; migrate the former default portrait and SVG fallbacks.
  const usesDefaultSocialImage = !image || image === legacyDefaultSocialImage || image === defaultSocialImage || /\.svg(?:\?|$)/i.test(image);
  const socialImage = usesDefaultSocialImage ? defaultSocialImage : image;
  assert(fs.existsSync(path.join(root, new URL(socialImage).pathname)), `Missing social image: ${file}`);
  html = meta(html, 'og:image', socialImage, true);
  const imageAlt = html.match(/property="og:image:alt" content="([^"]+)"/)?.[1];
  const socialAlt = usesDefaultSocialImage ? defaultSocialAlt : (imageAlt ? decode(imageAlt) : decode(title));
  html = meta(html, 'og:image:alt', socialAlt, true);
  html = meta(html, 'twitter:card', usesDefaultSocialImage ? 'summary_large_image' : 'summary');
  html = meta(html, 'twitter:title', decode(title));
  html = meta(html, 'twitter:description', decode(description));
  html = meta(html, 'twitter:image', socialImage);
  html = meta(html, 'twitter:image:alt', socialAlt);
  save(file, html);
}
// A catalogue destination may intentionally be noindex (e.g. registration).
// Its icon still follows the same contract without changing search eligibility.
for (const [file, record] of cataloguePages) {
  if (!files.includes(file)) save(file, syncCatalogueIcon(read(file), file, record));
}
let template = read('project-template.html');
if (!/name="robots"/.test(template)) template = template.replace('</head>', '<meta name="robots" content="noindex, follow">\n</head>');
save('project-template.html', template);
save('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(url => `  <url><loc>${url}</loc></url>`).join('\n')}\n</urlset>\n`);
if (mode === '--check' && changes) process.exitCode = 1;
console.log(`${files.length} indexable pages; ${changes} ${mode === '--write' ? 'updated files' : 'stale files'}.`);
