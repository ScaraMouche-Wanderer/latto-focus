importScripts('override.js');

const pending = new Map();
const generations = new Map();
async function execute(tabId, operation) {
  const generation = generations.get(tabId) || 0;
  const result = await chrome.scripting.executeScript({
    target: {tabId, frameIds: [0]}, world: 'MAIN',
    func: lattoFocusOverride, args: [operation],
  });
  if (result[0]?.error) throw new Error(result[0].error.message || 'Page rejected the override');
  const state = result[0]?.result;
  if (!state || typeof state.active !== 'boolean') throw new Error('Could not verify page state');
  if ((generations.get(tabId) || 0) !== generation) return {active: false};
  await chrome.action.setBadgeText({tabId, text: state.active ? 'ON' : ''});
  await chrome.action.setBadgeBackgroundColor({tabId, color: '#246b58'});
  await chrome.action.setTitle({tabId, title: state.active ? 'Latto Focus — ON for this page' : 'Latto Focus — off'});
  if ((generations.get(tabId) || 0) !== generation) {
    await chrome.action.setBadgeText({tabId, text: ''});
    await chrome.action.setTitle({tabId, title: 'Latto Focus — off after navigation'});
    return {active: false};
  }
  return state;
}
function apply(tabId, operation) {
  const task = (pending.get(tabId) || Promise.resolve()).catch(() => {}).then(() => execute(tabId, operation));
  pending.set(tabId, task);
  task.finally(() => {if (pending.get(tabId) === task) pending.delete(tabId);}).catch(() => {});
  return task;
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !['state', 'toggle', 'enable', 'disable'].includes(message?.operation)) return;
  (async () => {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!tab?.id) throw new Error('Open a website first');
    return apply(tab.id, message.operation);
  })().then(state => respond({ok: true, ...state}), error => respond({ok: false, error: error.message}));
  return true;
});
chrome.commands.onCommand.addListener(async command => {
  if (command !== 'toggle-focus') return;
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab?.id) return;
  try {await apply(tab.id, 'toggle');}
  catch (error) {
    await chrome.action.setBadgeText({tabId: tab.id, text: '!'});
    await chrome.action.setBadgeBackgroundColor({tabId: tab.id, color: '#a44635'});
    await chrome.action.setTitle({tabId: tab.id, title: 'Latto Focus: ' + error.message});
  }
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') {
    generations.set(tabId, (generations.get(tabId) || 0) + 1);
    chrome.action.setBadgeText({tabId, text: ''}).catch(() => {});
    chrome.action.setTitle({tabId, title: 'Latto Focus — off after navigation'}).catch(() => {});
  }
});
chrome.tabs.onRemoved.addListener(tabId => generations.delete(tabId));
