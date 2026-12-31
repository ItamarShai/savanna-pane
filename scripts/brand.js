#!/usr/bin/env node
// Keeps the app's name in one place.
//   node scripts/brand.js          copy brand.json into package.json, README.md, THIRD_PARTY_NOTICES.md
//                                  and .github/FUNDING.yml (GitHub's Sponsor button)
//   node scripts/brand.js --fill <in> [<out>]  fill {{SAFARI_APP…}} placeholders (the build uses this)
//   node scripts/brand.js --get <field>        print one brand.json field (name, id, bundleId…)
//   node scripts/brand.js --check  fail if the name, or the original project's names, appear in code
//                                  outside brand.json; also fail if package.json is out of step
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const brand = JSON.parse(readFileSync(join(ROOT, 'brand.json'), 'utf8'));
const BIN = 'bin/safari-app.js';

// Files that may name the app or credit the original: docs and legal text, not code.
const ALLOWED = [/^brand\.json$/, /^package\.json$/, /^README\.md$/, /^CHANGELOG\.md$/, /^LICENSE$/,
  /^THIRD_PARTY_NOTICES\.md$/, /\.template\.md$/, /^PLAN-[\w-]+\.md$/, /^PRD\.md$/, /^docs\//, /^scripts\/brand\.js$/, /\.png$/];
// The original project's names. Its credit lives in brand.json and the docs above.
const LEGACY = ['Safari Sidekick', 'safarisidekick', 'safari-sidekick', 'safari-mcp', 'philipglenn', 'philipvox',
  'SAFARI_MCP_', '__smcp', 'SMCP', 'sidekick'];

export function packageFields(b = brand) {
  return {
    name: b.id,
    bin: { [b.id]: BIN },
    ...(b.repository ? { repository: { type: 'git', url: `git+${b.repository.replace(/\.git$/, '')}.git` } } : {}),
    ...(b.homepage ? { homepage: b.homepage } : {}),
    ...(b.sponsor ? { funding: b.sponsor } : {})
  };
}

export function syncPackage(pkg, b = brand) {
  const out = { ...pkg, ...packageFields(b) };
  if (!b.repository) delete out.repository;
  if (!b.homepage) delete out.homepage;
  if (!b.sponsor) delete out.funding;
  out.files = [...new Set([...(pkg.files || []), 'brand.json'])];
  return out;
}

export function findStrays(files, read, b = brand) {
  const needles = [b.name, b.id, b.bundleId, ...LEGACY].filter(Boolean);
  const strays = [];
  for (const file of files) {
    if (ALLOWED.some((re) => re.test(file))) continue;
    const lines = read(file).split('\n');
    lines.forEach((line, i) => {
      for (const n of needles) {
        if (line.toLowerCase().includes(n.toLowerCase())) strays.push(`${file}:${i + 1}: "${n}"`);
      }
    });
  }
  return strays;
}

// Docs generated from templates: README.md and THIRD_PARTY_NOTICES.md.
const DOCS = [['README.template.md', 'README.md'], ['THIRD_PARTY_NOTICES.template.md', 'THIRD_PARTY_NOTICES.md']];
export async function renderDocs(b = brand) {
  const { fillBrand } = await import('../src/brand.js');
  const app = { ...b, repository: b.repository || '<repository URL>' };
  return DOCS.map(([src, dest]) => [dest, fillBrand(readFileSync(join(ROOT, src), 'utf8'), app)]);
}

// GitHub's Sponsor button reads .github/FUNDING.yml: a GitHub Sponsors account, or any other link.
export function fundingYml(b = brand) {
  if (!b.sponsor) return '';
  const gh = b.sponsor.match(/github\.com\/sponsors\/([\w-]+)/);
  return `# Generated from brand.json by npm run brand.\n${gh ? `github: [${gh[1]}]` : `custom: [${JSON.stringify(b.sponsor)}]`}\n`;
}
const FUNDING = '.github/FUNDING.yml';

function repoFiles() {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const fill = process.argv.indexOf('--fill');
  const get = process.argv.indexOf('--get');
  if (fill > 0) {
    const { fillBrand } = await import('../src/brand.js');
    const [src, dest] = process.argv.slice(fill + 1);
    writeFileSync(dest || src, fillBrand(readFileSync(src, 'utf8')));
    process.exit(0);
  }
  if (get > 0) { process.stdout.write(String(brand[process.argv[get + 1]] ?? '')); process.exit(0); }
  const pkgPath = join(ROOT, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const synced = syncPackage(pkg);
  if (process.argv.includes('--check')) {
    const problems = findStrays(repoFiles(), (f) => { try { return readFileSync(join(ROOT, f), 'utf8'); } catch { return ''; } });
    if (JSON.stringify(synced) !== JSON.stringify(pkg)) problems.unshift('package.json is out of step with brand.json: run npm run brand');
    for (const [dest, text] of [...await renderDocs(), [FUNDING, fundingYml()]]) {
      let now = '';
      try { now = readFileSync(join(ROOT, dest), 'utf8'); } catch {}
      if (now !== text) problems.unshift(`${dest} is out of step with its template: run npm run brand`);
    }
    if (problems.length) {
      console.error(`The app's name belongs only in brand.json. Use SAFARI_APP in code, or {{SAFARI_APP}} in templates:\n  ${problems.join('\n  ')}`);
      process.exit(1);
    }
    console.log(`Name check passed: "${brand.name}" is only in brand.json.`);
  } else {
    writeFileSync(pkgPath, JSON.stringify(synced, null, 2) + '\n');
    for (const [dest, text] of await renderDocs()) writeFileSync(join(ROOT, dest), text);
    const funding = fundingYml();
    if (funding) writeFileSync(join(ROOT, FUNDING), funding);
    console.log(`package.json now uses "${brand.id}" (${brand.name}).`);
  }
}
