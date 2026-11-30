# BUSY Codex

Codex usage on a BUSY Bar connected over USB or Wi-Fi: a large remaining percentage, a centered local clock, time until the quota resets, and a continuous progress bar.

![BUSY Codex display](docs/display.png)

## Install

Requirements:

- macOS, a BUSY Bar connected over USB, and HTTP API 27.12.0 or newer. Tested on stock firmware 1.3.1 / API 27.14.0.
- Node **24** and npm. Node 26 is not supported by the BUSY toolchain.
- Codex CLI installed, available on `PATH`, and signed in with ChatGPT. API-key-only usage is not supported by the quota endpoint.

```sh
git clone https://github.com/moltar-forge/busy-codex.git
cd busy-codex
nvm install
nvm use
npm ci
npm run setup
```

If you do not use nvm, install Node 24 through your preferred manager before running the npm commands.

Setup checks and builds the app, installs it on the bar, generates a macOS LaunchAgent for your current user, copies a self-contained updater into Application Support, and launches the display. It detects the Node and Codex executable paths; nothing is tied to a particular username or checkout location. The checkout can be moved after installation.

Re-run `npm run setup` after pulling updates. Re-running setup also repairs or replaces an existing installation. If your Node/Codex installation moves, run setup again to refresh the stored paths.

Optional setup arguments:

```sh
npm run setup -- --dry-run
npm run setup -- --codex /absolute/path/to/codex
npm run setup -- --addr 10.0.4.20
npm run setup -- --helper-only
```

`--helper-only` installs just the background updater. The app must already be installed on the device.

### Switch to Wi-Fi

Connect the BUSY Bar to Wi-Fi and enable HTTP API access over Wi-Fi in its web interface. The updater currently supports API access with password protection off; authenticated Wi-Fi access is not implemented. Setup does not change those device settings.

Once the device app is installed, point the Mac updater at the bar's Wi-Fi address:

```sh
npm run setup -- --helper-only --addr 192.168.1.50
```

Replace the example address with the bar's address shown in its network settings. The helper stores it locally; it is not committed to Git. USB is then unnecessary for updates. The Mac must still be awake and able to reach the bar on the local network. A DHCP reservation on your router prevents its address changing.

To switch back to USB:

```sh
npm run setup -- --helper-only --addr 10.0.4.20
```

## Remove

With the BUSY Bar connected:

```sh
npm run teardown
```

This stops the LaunchAgent, removes the installed updater and its local configuration/cache, and uninstalls the device app. It keeps the app's device settings and diagnostic logs. It never changes or deletes your Codex login, source checkout, or system Node installation.

```sh
npm run teardown -- --dry-run
npm run teardown -- --helper-only
```

If the device is disconnected, teardown still removes the Mac updater and reports that device removal is pending. Reconnect and repeat the command; already-removed components are skipped.

## Display and controls

- Large number: percentage of quota remaining. If multiple quota windows are present, use the one with the least remaining allowance.
- Center clock: 12-hour time from the BUSY Bar's configured local time.
- Upper right: time until the selected quota resets, such as `2d23h`.
- Expiring earned resets: only available reset credits that expire **before the weekly quota resets** qualify. When more than 24 hours remain, the right-hand panel alternates every 30 seconds between the earliest qualifying credit expiry and the normal quota-reset countdown. Both views put the countdown on top and their label (`RESET` or `CODEX`) underneath. In the final 24 hours, the amber credit-expiry warning stays visible continuously. In the final hour it turns red and counts down `MM:SS` each second. The large percentage and center clock stay visible. When a reset expires or is consumed, the alert clears. Credits with no expiry, or an expiry at/after the weekly reset, do not trigger this alert. If no weekly deadline is reported, no credit-expiry alert is shown.
- Bottom bar: remaining allowance; blue normally, red at 10% or less.
- `STALE` and amber: no fresh usage snapshot for ten minutes. `USB` / `--%`: no valid snapshot yet.
- During an eligible credit's **final hour**, hold **OK** until `USE? / TAPOK` appears, release, and tap **OK** to confirm within ten seconds. Back cancels the prompt. A normal OK/Start tap still refreshes.
- After confirmation: `WAIT / RESET`, then `USED / RESET` on success or `ERROR / RETRY` if it cannot be applied. The Mac must be awake and connected. Button pickup happens on the five-second mailbox poll, with additional API/network latency.
- The helper checks the exact credit again immediately before use. It will not substitute another credit, consume outside the final hour, or consume after the weekly reset. Confirmations expire after two minutes. Durable server idempotency keys prevent an uncertain response or duplicate button request from spending a second credit.
- During a pending confirmation, the bar reads acknowledgements every five seconds; normal on-device polling stays at 15 seconds. Back exits the app; long Back remains the firmware's force-quit gesture.

The app respects the device's brightness setting. If automatic brightness fluctuates, choose a fixed level in BUSY Bar settings. Setup does not change brightness.

## How it works

```text
Codex sign-in on the Mac
    │ read-only account/rateLimits/read (Codex app-server)
    ▼
Mac updater: usage every 60s; final-hour buttons every 5s
    │ tiny settings snapshot over USB or Wi-Fi HTTP
    ▼
BUSY Bar JavaScript app
    └─ percentage · clock · reset countdown · progress bar
```

The Mac must be awake, signed in, and able to reach the bar over USB or Wi-Fi for live usage updates. Credentials stay with Codex on the Mac. The bar receives only remaining percentage, window duration, quota reset timestamp, snapshot timestamp, and the earliest qualifying earned-reset expiry. Reset credit IDs stay on the Mac. It redeems a reset only after the physical OK-button confirmation described below. Credit IDs and server idempotency keys remain on the Mac. It never receives an access token. Physical button intents are written to app-local storage; only the Mac performs the authenticated reset API call.

Routine Codex usage checks remain once a minute. Only during the final hour of a fresh qualifying credit, the Mac checks a small on-device button mailbox every **five seconds**. No new Codex process or account request is made for those idle mailbox checks. Disconnected-device failures back off.

The updater writes immediately when usage changes, or every five minutes as a heartbeat. The bar checks its settings and local clock every 15 seconds, redrawing only when visible pixels change. During the final-hour expiry countdown, only the small alert panel updates each second; network polling stays at 15 seconds (five seconds only while awaiting a confirmed action). Network errors leave the app running; stale data is labeled. No firmware modifications or inference/model calls are needed. Merely viewing the warning or starting the app never consumes a reset.

## Installed files and troubleshooting

| Location | Purpose |
| --- | --- |
| `~/Library/Application Support/BUSYCodex/` | Installed updater, generated `config.json`, and usage cache |
| `~/Library/LaunchAgents/app.moltar.busy-codex-usage.plist` | Per-user launchd service, runs continuously after login |
| `~/Library/Logs/BUSYCodex/sync.log` | Diagnostic output retained by teardown |

```sh
# Run one sync from the checkout using Codex on PATH and the USB address.
npm run sync

# Inspect the background service.
launchctl print gui/$(id -u)/app.moltar.busy-codex-usage

# Inspect recent diagnostics.
tail -n 30 ~/Library/Logs/BUSYCodex/sync.log
```

For a one-off sync, `BUSY_BAR_ADDR` and `BUSY_CODEX_PATH` can override the address or executable. Generated configuration, caches, logs, and `.env` files are ignored by Git. No API key is needed.

If usage is stale, check USB/Wi-Fi connectivity, Mac sleep, and Codex sign-in. If the executable path is missing, activate Node 24 and re-run setup. The companion uses macOS's built-in curl for device requests because native Node networking from LaunchAgents was unreliable on the original Mac.

## Development

```sh
npm ci
npm test
npm run typecheck
npm run build
```

`npm test` checks quota selection, portable configuration, installer/reinstaller/removal behavior, XML escaping, and the updater against a simulated Codex process and HTTP device. These tests use temporary directories and do not touch real LaunchAgents or account credentials.

The app package is `dist/app.moltar.codex.tgz`. For device-only development:

```sh
npm run app:install
npm run app:run
npm run app:stop
npm run app:uninstall
```

CI runs the tests, type-check, and build. Tags matching the manifest version publish a device archive to a private GitHub release. Both the app package and Mac updater are required for a full installation.

References: [BUSY app instructions](https://go.busy.app/agents), [BUSY tooling](https://github.com/busy-app/busy-tools), [Codex app-server](https://learn.chatgpt.com/docs/app-server).
