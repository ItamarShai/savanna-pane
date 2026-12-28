// The app's name and identifiers, read from brand.json, the only file that spells them out.
// Everywhere else the app is SAFARI_APP: SAFARI_APP.name for people, SAFARI_APP.id for the command,
// folders and package, SAFARI_APP.bundleId for macOS.
import { readFileSync } from 'node:fs';

const raw = JSON.parse(readFileSync(new URL('../brand.json', import.meta.url), 'utf8'));

export const SAFARI_APP = Object.freeze({
  name: String(raw.name),
  id: String(raw.id),
  bundleId: String(raw.bundleId),
  repository: String(raw.repository || ''),
  homepage: String(raw.homepage || ''),
  // Where people can support the project (GitHub Sponsors), or ''.
  sponsor: String(raw.sponsor || ''),
  basedOn: Object.freeze({ ...(raw.basedOn || {}) })
});

// Fills the {{SAFARI_APP…}} placeholders in a template (pages, plists, the extension manifest).
export function fillBrand(text, app = SAFARI_APP) {
  return String(text)
    .replaceAll('{{SAFARI_APP_BUNDLE_ID}}', app.bundleId)
    .replaceAll('{{SAFARI_APP_REPOSITORY}}', app.repository)
    .replaceAll('{{SAFARI_APP_SPONSOR}}', app.sponsor || '')
    .replaceAll('{{SAFARI_APP_ID}}', app.id)
    .replaceAll('{{SAFARI_APP}}', app.name);
}

// "owner/repo" when brand.json names a GitHub repository, else ''.
export function githubRepo(app = SAFARI_APP) {
  const m = app.repository.match(/github\.com[/:]([^/]+\/[^/.]+)/);
  return m ? m[1] : '';
}
