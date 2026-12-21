// Keeps one connection to the host. The open connection also keeps this worker awake (Chrome 105+),
// so the icon count stays current with no new tab open.
const HOST = 'com.agenttab.host';
const BADGE_COLOR = '#d97706'; // the badge API takes a color value, not a CSS token
let state = { connecting: true };
const pages = new Set();

function publish(next) {
  state = next;
  const n = state.items?.filter((i) => i.group === 'needs').length || 0;
  chrome.action.setBadgeText({ text: n ? String(n) : '' });
  chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  for (const p of pages) p.postMessage(state);
}

function connect() {
  const port = chrome.runtime.connectNative(HOST);
  port.onMessage.addListener(publish);
  port.onDisconnect.addListener(() => {
    publish({ error: chrome.runtime.lastError?.message || 'The local helper stopped.' });
    setTimeout(connect, 5000);
  });
}

chrome.runtime.onConnect.addListener((p) => {
  pages.add(p);
  p.postMessage(state);
  p.onDisconnect.addListener(() => pages.delete(p));
});
chrome.runtime.onStartup.addListener(() => {}); // wakes the worker when Chrome starts
connect();
