// Yig‘ishdan keyin: service worker uchun fayllar ro‘yxati va versiya
import { readdirSync, statSync, readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
const dist = 'dist';
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
walk(dist);
const skip = (p) => /sw\.js$|\.map$|CNAME$|\.nojekyll$/.test(p) || /assets\/xlsx/.test(p);
const assets = files.filter((p) => !skip(p)).map((p) => './' + relative(dist, p).split('\\').join('/'));
const h = createHash('sha256');
for (const p of files.filter((p) => !skip(p)).sort()) h.update(readFileSync(p));
const version = h.digest('hex').slice(0, 12);
const tpl = readFileSync('tools/sw.template.js', 'utf8').replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(['./', ...assets], null, 0));
writeFileSync(join(dist, 'sw.js'), tpl);
if (existsSync('CNAME')) copyFileSync('CNAME', join(dist, 'CNAME'));
console.log(`sw.js: ${assets.length} ta fayl, versiya ${version}`);
