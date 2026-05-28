# Gamefound Endgame Alarm

A Chrome extension that watches a Gamefound campaign and fires loud, persistent desktop notifications when its Endgame countdown drops under a threshold you set. Useful when you want to top up your pledge in the final minutes but don't want to babysit the browser tab.

No accounts, no signups, no email setup — just install, paste a URL, and go.

## Install

1. Download or clone this folder.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick this folder.
5. Pin the extension to your toolbar from the puzzle-piece menu.

## Setup (under 30 seconds)

1. Click the extension icon → **Options**.
2. Paste the Gamefound campaign URL.
3. Set your threshold (`300` = 5 min is the default).
4. Click **Save**, then **Test notification** to make sure Chrome shows it.
5. Flip the **Monitoring enabled** toggle.
6. Click **Open campaign tab** — keep that tab open while you want to be alerted.

## Daily use

Click the extension icon. The popup shows:

- A big on/off switch.
- Current campaign title, time remaining, and your threshold.
- Whether the campaign tab is currently open (with a button to open or focus it).
- A **Test alert** button, **Check now**, and **Options**.

When the threshold trips, you'll get a Chrome desktop notification that requires interaction to dismiss. New ones keep firing on your spam interval until either the campaign ends, you toggle monitoring off, or the timer climbs back above your threshold (Endgame extends with each new pledge).

Click any notification to jump straight to the campaign tab.

## Sharing with other backers

Zip this folder and hand it around. There's nothing per-user to configure besides the campaign URL, so recipients just unzip → load unpacked → paste URL → toggle on. No accounts needed by anyone.

You can pre-edit `options.html` or `background.js` to hardcode the campaign URL as the default if you want to make it even easier.

## Files

```
manifest.json     MV3 manifest
background.js     Service worker: polls + fires notifications
content.js        DOM scraper, runs on gamefound.com pages
options.html/js   Setup page
popup.html/js     Status + quick toggle
icons/            Toolbar icons
README.md         You are here
```

## Caveats

- **The campaign tab must stay open.** Chrome extensions can't scrape a page without it loaded. The popup tells you whether the tab is currently open and lets you open or focus it in one click.
- **Chrome alarms have a 6-second floor.** Poll and spam intervals won't go below 6.
- **Notifications need to be allowed by your OS.** On Windows, check Settings → System → Notifications and make sure Chrome can show notifications (and isn't in Focus Assist). On macOS, System Settings → Notifications → Google Chrome → Allow Notifications.
- **All settings stay local** to your machine via `chrome.storage.local`. Nothing leaves your computer except the polling requests to Gamefound (which already happen when you visit the page).
