// content.js - scrapes the Endgame countdown timer from a Gamefound campaign page.
// Tries several selectors then falls back to text-pattern scanning.

(function () {
  "use strict";

  const TIMER_SELECTORS = [
    "[data-qa='project-summary:EndgameTimer']",
    "[data-qa*='EndgameTimer' i]",
    "[data-qa*='endgame' i]",
    "[data-testid*='endgame' i]",
    "[data-testid*='countdown' i]",
    "[class*='endgame' i] [class*='countdown' i]",
    "[class*='endgame-timer' i]",
    "[class*='Endgame'] time",
    "[class*='countdown' i]",
    "[class*='timer' i]",
    "time[datetime]"
  ];

  const H = "h(?:rs?|ours?)?";
  const M = "m(?:ins?|inutes?)?";
  const S = "s(?:ecs?|econds?)?";
  const D = "d(?:ays?)?";
  const TIME_PATTERNS = [
    new RegExp("(\\d+)\\s*" + D + "\\s*(\\d+)\\s*" + H + "\\s*(\\d+)\\s*" + M + "\\s*(\\d+)\\s*" + S, "i"),
    new RegExp("(\\d+)\\s*" + H + "\\s*(\\d+)\\s*" + M + "\\s*(\\d+)\\s*" + S, "i"),
    new RegExp("(\\d+)\\s*" + M + "\\s*(\\d+)\\s*" + S, "i"),
    /(\d{1,3}):(\d{2}):(\d{2}):(\d{2})/,
    /(\d{1,3}):(\d{2}):(\d{2})/,
    /(\d{1,2}):(\d{2})/
  ];

  function parseTimeText(raw) {
    if (!raw) return null;
    const text = String(raw).trim();
    let m = text.match(TIME_PATTERNS[0]);
    if (m) return parseInt(m[1],10)*86400 + parseInt(m[2],10)*3600 + parseInt(m[3],10)*60 + parseInt(m[4],10);
    m = text.match(TIME_PATTERNS[1]);
    if (m) return parseInt(m[1],10)*3600 + parseInt(m[2],10)*60 + parseInt(m[3],10);
    m = text.match(TIME_PATTERNS[2]);
    if (m) return parseInt(m[1],10)*60 + parseInt(m[2],10);
    m = text.match(TIME_PATTERNS[3]);
    if (m) return parseInt(m[1],10)*86400 + parseInt(m[2],10)*3600 + parseInt(m[3],10)*60 + parseInt(m[4],10);
    m = text.match(TIME_PATTERNS[4]);
    if (m) return parseInt(m[1],10)*3600 + parseInt(m[2],10)*60 + parseInt(m[3],10);
    m = text.match(TIME_PATTERNS[5]);
    if (m) return parseInt(m[1],10)*60 + parseInt(m[2],10);
    return null;
  }

  function tryDatetimeAttribute(el) {
    const dt = el.getAttribute("datetime")
      || el.getAttribute("data-end")
      || el.getAttribute("data-end-date")
      || el.getAttribute("data-endtime");
    if (!dt) return null;
    const target = new Date(dt).getTime();
    if (isNaN(target)) return null;
    return Math.max(0, Math.floor((target - Date.now()) / 1000));
  }

  function findTimerSeconds(customSelector) {
    const selectors = customSelector ? [customSelector, ...TIMER_SELECTORS] : TIMER_SELECTORS;
    for (const sel of selectors) {
      let nodes;
      try { nodes = document.querySelectorAll(sel); } catch (e) { continue; }
      for (const node of nodes) {
        const fromAttr = tryDatetimeAttribute(node);
        if (fromAttr !== null && fromAttr >= 0) return { seconds: fromAttr, source: sel + " (datetime)" };
        const text = (node.innerText || node.textContent || "").trim();
        if (!text) continue;
        const parsed = parseTimeText(text);
        if (parsed !== null) return { seconds: parsed, source: sel + " (text)" };
      }
    }
    // Last-resort: scan near the word "endgame" in body text.
    const bodyText = document.body ? document.body.innerText : "";
    if (/endgame/i.test(bodyText)) {
      const idx = bodyText.search(/endgame/i);
      const window = bodyText.slice(Math.max(0, idx - 200), idx + 400);
      const parsed = parseTimeText(window);
      if (parsed !== null) return { seconds: parsed, source: "body-text-near-endgame" };
    }
    return null;
  }

  function getCampaignTitle() {
    const ogTitle = document.querySelector("meta[property='og:title']");
    if (ogTitle && ogTitle.content) return ogTitle.content.trim();
    const h1 = document.querySelector("h1");
    if (h1) return h1.innerText.trim();
    return document.title;
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === "scrape_timer") {
      try {
        const result = findTimerSeconds(msg.customSelector);
        sendResponse({
          ok: true,
          found: !!result,
          seconds: result ? result.seconds : null,
          source: result ? result.source : null,
          title: getCampaignTitle()
        });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
      return true;
    }
  });
})();
