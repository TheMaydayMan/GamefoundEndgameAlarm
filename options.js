// options.js
const FIELDS = [
  "enabled",
  "campaignUrl",
  "customSelector",
  "thresholdSeconds",
  "pollIntervalSeconds",
  "spamIntervalSeconds"
];

const DEFAULTS = {
  enabled: false,
  campaignUrl: "",
  customSelector: "",
  thresholdSeconds: 300,
  pollIntervalSeconds: 30,
  spamIntervalSeconds: 15
};

function isGamefoundUrl(u) {
  try {
    const h = new URL(u).host;
    return h === "gamefound.com" || h.endsWith(".gamefound.com");
  } catch (_) { return false; }
}

async function load() {
  const s = await chrome.storage.local.get(DEFAULTS);
  for (const f of FIELDS) {
    const el = document.getElementById(f);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!s[f];
    else el.value = s[f] == null ? "" : s[f];
  }
  updateBanners();
}

function readForm() {
  const patch = {};
  for (const f of FIELDS) {
    const el = document.getElementById(f);
    if (!el) continue;
    if (el.type === "checkbox") patch[f] = el.checked;
    else if (el.type === "number") {
      const v = parseInt(el.value, 10);
      patch[f] = isNaN(v) ? DEFAULTS[f] : v;
    } else {
      patch[f] = el.value.trim();
    }
  }
  return patch;
}

function getMissing(patch) {
  const missing = [];
  if (!patch.campaignUrl) missing.push("Campaign URL");
  else if (!isGamefoundUrl(patch.campaignUrl)) missing.push("(Campaign URL must be on gamefound.com)");
  return missing;
}

function updateBanners() {
  const patch = readForm();
  const missing = getMissing(patch);
  document.getElementById("readyBanner").style.display = missing.length ? "none" : "block";
  document.getElementById("setupBanner").style.display = missing.length ? "block" : "none";
  document.getElementById("missingList").textContent = missing.join(", ");
}

async function save() {
  const patch = readForm();
  await chrome.storage.local.set(patch);
  await chrome.runtime.sendMessage({ type: "settings_updated" });
  flash("Saved.");
  updateBanners();
}

function flash(text) {
  const el = document.getElementById("status");
  el.textContent = text;
  setTimeout(() => (el.textContent = ""), 2500);
}

document.getElementById("save").addEventListener("click", save);
document.getElementById("test").addEventListener("click", async () => {
  await save();
  await chrome.runtime.sendMessage({ type: "manual_test_alerts" });
  flash("Test notification fired.");
});
document.getElementById("poll").addEventListener("click", async () => {
  await save();
  await chrome.runtime.sendMessage({ type: "manual_poll" });
  flash("Polled.");
});
document.getElementById("reset").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "reset_trip" });
  flash("Trip state reset.");
});

for (const f of FIELDS) {
  const el = document.getElementById(f);
  if (el) el.addEventListener("input", updateBanners);
  if (el && el.type === "checkbox") el.addEventListener("change", updateBanners);
}

load();
