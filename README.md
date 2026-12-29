<p align="center">
  <img src="assets/banner.svg" width="100%" alt="Latto Focus — Minimal Companion Browser Extension" />
</p>

<p align="center">
  <a href="#permissions--privacy">Permissions</a> ·
  <a href="#structure">Structure</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#ecosystem">Ecosystem</a>
</p>

The minimal companion browser extension and local start page for **Latto** focus sessions. Designed to keep only the active study or work tab clean — with zero tracking, zero network access, and the smallest possible Manifest V3 permission footprint.

---

## Permissions & Privacy

| Permission | Why it exists |
| --- | --- |
| `activeTab` | Only activates on the single tab you explicitly click to enable |
| `scripting` | Injects the lightweight focus style/behavior into that tab's main document |

**Explicitly excluded:** no host permissions, no network client, no persistent website blocklist, no clipboard access, no keystroke recording, and no page-content collection.

---

## Structure

- [`extension/`](extension/) — Manifest V3 browser extension loaded into Chromium / Brave.
- [`start.html`](start.html) — Calm local landing page opened for a dedicated focus browser profile.
- [`tests/`](tests/) — Automated verification tests.

---

## Usage

Open `chrome://extensions` or `brave://extensions`, enable **Developer mode**, and click **Load unpacked** pointing at `extension/` — or launch with a dedicated Chromium profile:

```sh
chromium --user-data-dir=~/.local/share/latto-focus-browser/profile \
         --load-extension="$PWD/extension" \
         --new-window "file://$PWD/start.html"
```

---

## Ecosystem

[**latto-studio**](https://github.com/ScaraMouche-Wanderer/latto-studio) ·
[**dock-studio**](https://github.com/ScaraMouche-Wanderer/dock-studio) ·
[**sideclick**](https://github.com/ScaraMouche-Wanderer/sideclick) ·
[**single-vault**](https://github.com/ScaraMouche-Wanderer/single-vault) ·
[**gnome-shell-tweaks**](https://github.com/ScaraMouche-Wanderer/gnome-shell-tweaks)
