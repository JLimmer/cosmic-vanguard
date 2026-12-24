# Cosmic Vanguard — Data Inventory

made by Grassfire Forge

## Summary
Cosmic Vanguard is a static browser game. It collects no personal data, uses no accounts, and sends nothing to any server beyond loading its own files.

## Data stored on the device
| Item | Where | Key | Purpose | Leaves the device? |
|---|---|---|---|---|
| Best score (Easy) | Browser localStorage | `cosmic_vanguard_highscore_EASY` | Show the Easy record on the title screen | No |
| Best score (Medium) | Browser localStorage | `cosmic_vanguard_highscore_MEDIUM` | Show the Medium record | No |
| Best score (Hard) | Browser localStorage | `cosmic_vanguard_highscore_HARD` | Show the Hard record | No |
| Best score (legacy overall) | Browser localStorage | `cosmic_vanguard_highscore` | Read for the in-game "High" display | No |
| Sound on/off | In memory only | none | Mute toggle for the current session | No |

Older versions saved scores under a legacy key prefix. On first load the game copies any legacy score to the new `cosmic_vanguard_` key and removes the legacy key.

Players can delete all saved scores with **About & Credits → Reset local scores**. Clearing the browser's site data also removes them.

## Not collected
- No names, email addresses, contacts, location, photos, microphone or camera.
- No analytics, advertising, tracking cookies or fingerprinting.
- No payments or in-app purchases (play to win: all upgrades are earned in play).
- No AI or third-party API calls.

## Network requests
Only the game's own files from the same site: `index.html`, `ships.js`, `manifest.json`, `icon.png`, `icon-192.png`, `icon.svg`. The Privacy link opens https://grassfireforge.com.au/privacy only if the player clicks it, and Support opens the player's email app (`mailto:hello@grassfireforge.com.au`).

## Children
The game contains no chat, no user-generated content and no data collection. Age rating answers should reflect cartoon space combat only.
