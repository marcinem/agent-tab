// One-time setup: tells Chrome (and other Chromium browsers you have) how to start the host.
import { writeFileSync, chmodSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const NAME = 'com.agenttab.host';
const EXTENSION_ID = 'edpicglcefbpgpmammanpjmhmijnefdk'; // fixed by "key" in extension/manifest.json
const root = fileURLToPath(new URL('.', import.meta.url));
const run = `${root}host/run.sh`;

// Chrome starts hosts with a bare PATH, so pin the node that ran this install.
// shortcut: breaks if this node version is removed (nvm); rerun the install then.
writeFileSync(run, `#!/bin/sh\nexec "${process.execPath}" --no-warnings "${root}host/host.mjs"\n`);
chmodSync(run, 0o755);

const manifest = JSON.stringify({
  name: NAME, description: 'Agent tab: T3 Code status', path: run, type: 'stdio',
  allowed_origins: [`chrome-extension://${EXTENSION_ID}/`],
}, null, 2);

const support = `${homedir()}/Library/Application Support`;
const browsers = ['Google/Chrome', 'Google/Chrome Beta', 'Google/Chrome Canary', 'Chromium',
  'BraveSoftware/Brave-Browser', 'Microsoft Edge', 'Arc/User Data', 'Vivaldi'];
let count = 0;
for (const b of browsers) {
  if (!existsSync(`${support}/${b}`)) continue;
  mkdirSync(`${support}/${b}/NativeMessagingHosts`, { recursive: true });
  writeFileSync(`${support}/${b}/NativeMessagingHosts/${NAME}.json`, manifest);
  console.log(`Installed for ${b}`);
  count++;
}
if (!count) console.log('No supported browser found. This setup is macOS only for now.');
