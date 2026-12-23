# Privacy Policy for Horizon Tab

**Last updated:** December 2026  
**Developer:** Kovvuri Nandi Vardhan Reddy ([GitHub](https://github.com/NandiVardhan2007/HorizonTab))

Horizon Tab has **no backend server**, collects **no analytics or telemetry**, uses **no advertising or tracking cookies**, and never sells or transmits your personal data to the developer.

## Data Stored Locally
All of the following stay strictly on your device in Chrome's extension storage (`chrome.storage.local`), IndexedDB, and Cache Storage:
- App shortcuts, dock layout, modes (Chill, Work, custom modes), and visual settings
- Notes, sticky notes, to-do lists, and widget configurations
- Custom wallpapers and the optional on-device 3D Wallpaper Engine depth model
- Optional local "Keep watching" progress (title, episode, poster URL, and playback timestamp) from Prime Video, Netflix, and JioHotstar

## Optional Network Requests
Horizon Tab only makes network requests for features you actively use:
- **App & shortcut icons:** Fetches site metadata/icons from websites you add, Apple's public iTunes Search API, Google's favicon service, or Brandfetch (only if you enter your own Brandfetch client ID).
- **Weather:** Fetches forecasts and city search results from [Open-Meteo](https://open-meteo.com/). If you grant browser geolocation, only coordinates are sent to Open-Meteo to look up local weather. The last coordinates stay on your computer and are excluded from exported backups.
- **3D Wallpaper Engine:** Downloads the quantized Depth Anything V2 Small ONNX model (~27 MB) from Hugging Face only when you click Download. All image depth processing runs locally on your computer; your photos never leave your device.
- **Widgets you connect:** Fetches data directly from the services you configure (GitHub, LeetCode, Google Calendar ICS feeds, GitLab, Jira, Pinterest) using your browser or tokens you provide. Credentials and tokens stay on your computer and are excluded from exported backups.
- **Gmail accounts widget:** Reads Gmail's inbox Atom feed (`mail.google.com/mail/u/N/feed/atom`) using your existing browser session solely to list signed-in Gmail addresses locally; the list is excluded from backups.
- **Update check (unpacked installs only):** Checks `api.github.com/repos/NandiVardhan2007/HorizonTab/releases/latest` once a day when installed unpacked outside the Chrome Web Store. Chrome Web Store installs rely on Chrome's built-in updater and disable this check.

## Data Deletion
Uninstalling Horizon Tab removes all locally stored extension data. You can also reset everything anytime from **Settings → Backup → Reset everything**.

## Contact
For privacy questions or support, please open an issue at [github.com/NandiVardhan2007/HorizonTab/issues](https://github.com/NandiVardhan2007/HorizonTab/issues).
