// background.js - service worker for Gamefound Endgame Alarm.
// Watches a Gamefound campaign tab and fires loud desktop notifications
// when the Endgame countdown drops under the configured threshold.

const DEFAULTS = {
  // user config
  enabled: false,
  campaignUrl: "",
  thresholdSeconds: 60 * 5,
  pollIntervalSeconds: 30,
  spamIntervalSeconds: 15,
  customSelector: "",
  // runtime state
  _lastSeconds: null,
  _lastSource: null,
  _lastCampaignTitle: "",
  _lastError: "",
  _tripped: false,
  _lastSpamAt: 0,
  _alertsSent: 0,
  _campaignTabId: null
};

const POLL_ALARM = "gf-endgame-poll";
const SPAM_ALARM = "gf-endgame-spam";

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}
async function setSettings(patch) {
  await chrome.storage.local.set(patch);
}

function isGamefoundUrl(u) {
  try {
    const h = new URL(u).host;
    return h === "gamefound.com" || h.endsWith(".gamefound.com");
  } catch (_) { return false; }
}

function sameCampaignUrl(a, b) {
  try {
    const A = new URL(a);
    const B = new URL(b);
    return A.host === B.host && A.pathname.replace(/\/+$/, "") === B.pathname.replace(/\/+$/, "");
  } catch (_) { return false; }
}

function isConfigured(s) {
  return !!(s.campaignUrl && isGamefoundUrl(s.campaignUrl));
}

// --- alarms ------------------------------------------------------------------

async function _ensureAlarmsCore() {
  const s = await getSettings();
  await chrome.alarms.clear(POLL_ALARM);
  if (s.enabled) {
    const minutes = Math.max(0.1, s.pollIntervalSeconds / 60);
    chrome.alarms.create(POLL_ALARM, { delayInMinutes: 0.05, periodInMinutes: minutes });
  }
  await chrome.alarms.clear(SPAM_ALARM);
  if (s.enabled && s._tripped) {
    const minutes = Math.max(0.1, s.spamIntervalSeconds / 60);
    chrome.alarms.create(SPAM_ALARM, { delayInMinutes: minutes, periodInMinutes: minutes });
  }
}

// --- toolbar badge --------------------------------------------------------

async function refreshBadge() {
  const s = await getSettings();
  try {
    if (!s.enabled) {
      await chrome.action.setBadgeText({ text: "" });
      await chrome.action.setTitle({ title: "Endgame Alarm (off)" });
      return;
    }
    if (s._tripped) {
      await chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
      await chrome.action.setBadgeText({ text: "!" });
      await chrome.action.setTitle({ title: "Endgame Alarm - TRIPPED, alert #" + (s._alertsSent || 0) });
    } else {
      await chrome.action.setBadgeBackgroundColor({ color: "#16a34a" });
      await chrome.action.setBadgeText({ text: "ON" });
      await chrome.action.setTitle({ title: "Endgame Alarm - monitoring" });
    }
  } catch (_) {}
}

async function ensureAlarms() {
  await _ensureAlarmsCore();
  await refreshBadge();
}

// --- tab tracking ------------------------------------------------------------

async function getKnownTab() {
  const s = await getSettings();
  if (!s._campaignTabId) return null;
  try {
    const t = await chrome.tabs.get(s._campaignTabId);
    if (!t || !t.url) { await setSettings({ _campaignTabId: null }); return null; }
    if (!sameCampaignUrl(t.url, s.campaignUrl)) {
      await setSettings({ _campaignTabId: null });
      return null;
    }
    return t;
  } catch (_) {
    await setSettings({ _campaignTabId: null });
    return null;
  }
}

async function findExistingMatchingTab(campaignUrl) {
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    if (!t.url) continue;
    if (sameCampaignUrl(t.url, campaignUrl)) return t;
  }
  return null;
}

async function openOrFocusCampaignTab(focus) {
  const s = await getSettings();
  if (!s.campaignUrl) return { ok: false, reason: "No campaign URL configured." };
  if (!isGamefoundUrl(s.campaignUrl)) return { ok: false, reason: "URL is not a gamefound.com address." };

  let tab = await getKnownTab();
  if (!tab) tab = await findExistingMatchingTab(s.campaignUrl);
  if (!tab) {
    tab = await chrome.tabs.create({ url: s.campaignUrl, active: !!focus });
  } else if (focus) {
    try {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId !== undefined) {
        await chrome.windows.update(tab.windowId, { focused: true });
      }
    } catch (_) {}
  }
  await setSettings({ _campaignTabId: tab.id });
  return { ok: true, tabId: tab.id };
}

async function ensureBackgroundTab() {
  return await openOrFocusCampaignTab(false);
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const s = await getSettings();
  if (s._campaignTabId === tabId) {
    await setSettings({ _campaignTabId: null });
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  const s = await getSettings();
  if (s._campaignTabId === tabId && !sameCampaignUrl(changeInfo.url, s.campaignUrl)) {
    await setSettings({ _campaignTabId: null });
  }
});

// --- content script messaging ------------------------------------------------

async function waitForTabComplete(tabId, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    let t;
    try { t = await chrome.tabs.get(tabId); } catch (_) { return false; }
    if (t && t.status === "complete" && t.url && isGamefoundUrl(t.url)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function injectContentScript(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    return true;
  } catch (_) { return false; }
}

async function messageTabWithRetry(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (e1) {
    const injected = await injectContentScript(tabId);
    if (!injected) throw new Error("inject failed: " + e1.message);
    await new Promise((r) => setTimeout(r, 400));
    return await chrome.tabs.sendMessage(tabId, message);
  }
}

// --- scrape + evaluate -------------------------------------------------------

async function scrapeTimer() {
  const s = await getSettings();
  if (!s.campaignUrl) {
    await setSettings({ _lastError: "No campaign URL configured." });
    return null;
  }
  if (!isGamefoundUrl(s.campaignUrl)) {
    await setSettings({ _lastError: "Campaign URL must be on gamefound.com." });
    return null;
  }

  let tab = await getKnownTab();
  if (!tab) {
    const r = await ensureBackgroundTab();
    if (!r.ok) {
      await setSettings({ _lastError: r.reason || "Could not open campaign tab." });
      return null;
    }
    try { tab = await chrome.tabs.get(r.tabId); } catch (_) {}
  }
  if (!tab || !tab.id) {
    await setSettings({ _lastError: "Could not open campaign tab." });
    return null;
  }

  await waitForTabComplete(tab.id, 8000);

  try {
    const resp = await messageTabWithRetry(tab.id, {
      type: "scrape_timer",
      customSelector: s.customSelector || null
    });
    if (!resp || !resp.ok) {
      await setSettings({ _lastError: "Content script error: " + (resp && resp.error) });
      return null;
    }
    await setSettings({
      _lastSeconds: resp.seconds,
      _lastSource: resp.source,
      _lastCampaignTitle: resp.title || "",
      _lastError: resp.found ? "" : "Timer element not found on page."
    });
    return resp;
  } catch (e) {
    await setSettings({ _lastError: "sendMessage failed: " + e.message });
    return null;
  }
}

function formatTime(seconds) {
  if (seconds == null) return "unknown";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const parts = [];
  if (d) parts.push(d + "d");
  if (h || d) parts.push(h + "h");
  parts.push(m + "m");
  parts.push(s + "s");
  return parts.join(" ");
}

// --- notifications -----------------------------------------------------------

async function fireNotification(s, count) {
  const id = "gf-endgame-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  try {
    await chrome.notifications.create(id, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "ENDGAME ALERT - " + formatTime(s._lastSeconds) + " left",
      message:
        (s._lastCampaignTitle || "Gamefound campaign") +
        "\nClick to open the campaign. Alert #" + count + ".",
      contextMessage: "Threshold: " + formatTime(s.thresholdSeconds),
      priority: 2,
      requireInteraction: true,
      silent: false
    });
  } catch (e) {
    return { ok: false, reason: "notification error: " + e.message };
  }
  return { ok: true };
}

// Clicking a notification opens / focuses the campaign tab.
chrome.notifications.onClicked.addListener(async (id) => {
  if (id && id.startsWith("gf-endgame-")) {
    await openOrFocusCampaignTab(true);
    try { await chrome.notifications.clear(id); } catch (_) {}
  }
});

async function fireAlerts() {
  const s = await getSettings();
  const n = s._alertsSent + 1;
  const res = await fireNotification(s, n);
  await setSettings({
    _alertsSent: n,
    _lastSpamAt: Date.now(),
    _lastError: res.ok ? "" : res.reason
  });
}

async function evaluate() {
  const before = await getSettings();
  if (!before.enabled) return;
  const resp = await scrapeTimer();
  const after = await getSettings();
  if (!resp || resp.seconds == null) return;

  const tripped = resp.seconds <= after.thresholdSeconds;
  if (tripped && !after._tripped) {
    await setSettings({ _tripped: true, _alertsSent: 0 });
    await fireAlerts();
    await ensureAlarms();
  } else if (!tripped && after._tripped) {
    await setSettings({ _tripped: false });
    await ensureAlarms();
  }
}

// --- lifecycle + messaging ---------------------------------------------------

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.get(DEFAULTS);
  await ensureAlarms();
  await refreshBadge();
});
chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarms();
  await refreshBadge();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === POLL_ALARM) {
    await evaluate();
  } else if (alarm.name === SPAM_ALARM) {
    const s = await getSettings();
    if (s.enabled && s._tripped) await fireAlerts();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.type) return;
    if (msg.type === "settings_updated") {
      await ensureAlarms();
      sendResponse({ ok: true });
    } else if (msg.type === "manual_poll") {
      await evaluate();
      sendResponse({ ok: true });
    } else if (msg.type === "manual_test_alerts") {
      await fireAlerts();
      sendResponse({ ok: true });
    } else if (msg.type === "reset_trip") {
      await setSettings({ _tripped: false, _alertsSent: 0, _lastSpamAt: 0 });
      await ensureAlarms();
      sendResponse({ ok: true });
    } else if (msg.type === "open_campaign_tab") {
      const r = await openOrFocusCampaignTab(true);
      sendResponse(r);
    } else if (msg.type === "get_status") {
      const s = await getSettings();
      const tab = await getKnownTab();
      sendResponse({
        ok: true,
        settings: s,
        ready: isConfigured(s),
        tabOpen: !!tab,
        tabUrl: tab ? tab.url : null
      });
    }
  })();
  return true;
});
