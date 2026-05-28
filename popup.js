// popup.js
function fmt(seconds) {
  if (seconds == null) return "—";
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

let isUpdatingToggle = false;

async function refresh() {
  let resp;
  try { resp = await chrome.runtime.sendMessage({ type: "get_status" }); } catch (_) { return; }
  if (!resp || !resp.ok) return;
  const s = resp.settings;

  document.getElementById("setupBanner").style.display = resp.ready ? "none" : "block";

  const errEl = document.getElementById("errBanner");
  if (s._lastError) { errEl.textContent = s._lastError; errEl.style.display = "block"; }
  else { errEl.style.display = "none"; }

  if (!isUpdatingToggle) {
    const toggle = document.getElementById("enabledToggle");
    toggle.checked = !!s.enabled;
    toggle.disabled = !resp.ready;
  }
  document.getElementById("monitoringHint").textContent = s.enabled
    ? (s._tripped ? "Tripped — firing notifications" : "On — polling")
    : (resp.ready ? "Off — flip the switch to start" : "Add a campaign URL in Options first");

  document.getElementById("title").textContent =
    s._lastCampaignTitle || (s.campaignUrl ? "(not yet scraped)" : "(unset)");
  document.getElementById("remaining").textContent = fmt(s._lastSeconds);
  document.getElementById("threshold").textContent = fmt(s.thresholdSeconds);
  document.getElementById("tripped").innerHTML = s._tripped
    ? '<span class="pill trip">YES</span>'
    : '<span class="pill off">no</span>';
  document.getElementById("alerts").textContent = s._alertsSent || 0;

  const tabEl = document.getElementById("tabStatus");
  const openBtn = document.getElementById("openTab");
  if (!s.campaignUrl) {
    tabEl.innerHTML = '<span class="pill off">no URL set</span>';
    openBtn.disabled = true;
    openBtn.textContent = "Open campaign tab";
  } else if (resp.tabOpen) {
    tabEl.innerHTML = '<span class="pill on">open</span>';
    openBtn.disabled = false;
    openBtn.textContent = "Switch to campaign tab";
  } else {
    tabEl.innerHTML = '<span class="pill warn">closed</span>';
    openBtn.disabled = false;
    openBtn.textContent = "Open campaign tab";
  }
}

document.getElementById("enabledToggle").addEventListener("change", async (e) => {
  isUpdatingToggle = true;
  await chrome.storage.local.set({ enabled: e.target.checked });
  await chrome.runtime.sendMessage({ type: "settings_updated" });
  setTimeout(() => { isUpdatingToggle = false; refresh(); }, 100);
});

document.getElementById("openTab").addEventListener("click", async () => {
  const r = await chrome.runtime.sendMessage({ type: "open_campaign_tab" });
  if (r && !r.ok) {
    const errEl = document.getElementById("errBanner");
    errEl.textContent = r.reason || "Could not open tab.";
    errEl.style.display = "block";
  }
  setTimeout(refresh, 300);
});

document.getElementById("test").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "manual_test_alerts" });
});

document.getElementById("poll").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "manual_poll" });
  setTimeout(refresh, 1500);
});

document.getElementById("opts").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

refresh();
setInterval(refresh, 2000);
