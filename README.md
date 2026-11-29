# Phonebox

**Turn a spare phone into a dashboard for your coding agents.** Prop it up sideways next to your keyboard. You can then:

- **Approve or deny** commands, file edits, and other tool requests from Claude Code
- **Answer questions** agents ask (multiple choice or your own words), and **approve plans**
- **Message an agent**: the message is delivered when its current turn ends
- **Watch your plan limits**: Claude's 5-hour and weekly usage, Codex's limits and credits, and any other provider you report
- **See every agent at a glance**: what's working, what's idle, and what's waiting on you

![Phonebox showing a command waiting for approval](docs/screenshots/permission.png)

It runs as a small host on your Mac and a web page your phone opens over your Wi-Fi. Save the page to your Home Screen and it runs full screen like an app. There's no App Store, cloud service, or account, and no data leaves your network.

| Answer questions | Review plans | Plan usage |
| --- | --- | --- |
| ![Question](docs/screenshots/question.png) | ![Plan](docs/screenshots/plan.png) | ![Usage](docs/screenshots/usage.png) |

## Install

You need **Node.js 20+** and **Claude Code** on your Mac (Linux works too).

```bash
git clone https://github.com/carltonking/phonebox.git
cd phonebox
./install.sh
```

The installer builds the dashboard, adds Phonebox's hooks to `~/.claude/settings.json`, and starts the host. Your existing hooks stay where they are, and a backup of your settings is saved first. It then prints a QR code.

1. **Scan the QR code** with your phone's camera and open the link.
2. Check that the **check code** matches the one on your computer, then tap **Pair this phone**.
3. Tap **Share → Add to Home Screen**. Open Phonebox from the Home Screen and turn the phone sideways.

**Keep it running:** `./install.sh --login` starts Phonebox now and again every time you log in. To remove it, run `npm run login:remove`.

**Keep the screen on:** iOS closes the connection when the phone locks. For a desk dashboard, put the phone on a charger and set **Settings → Display & Brightness → Auto-Lock → Never**.

### Use it from anywhere (Tailscale)

Out of the box, the phone has to be on the same Wi-Fi as your computer. To use it anywhere, on any network including cellular, use [Tailscale](https://tailscale.com). It's a free private network between your own devices, and nothing is exposed to the public internet.

1. Install Tailscale on your computer and your phone, and sign in to the same account on both.
2. Restart Phonebox (`./install.sh --login`, or stop and rerun `npm start`). It finds the Tailscale address on its own.
3. On your computer, open <http://127.0.0.1:8741>, tap the QR button, and choose **Anywhere · Tailscale**. Scan, pair, and add it to your Home Screen.

A phone paired on the home Wi-Fi address needs pairing again for the Tailscale address, because each address is a separate site to the phone. Keep the Tailscale one: it works at home too. Don't expose the host with a public tunnel or port forwarding. It trusts requests that arrive from the computer itself, so a tunnel would bypass pairing.

To pair another phone later, open <http://127.0.0.1:8741> on your computer and tap the QR button.

### Try it without agents

```bash
npm install && npm run build && npm run demo
```

This opens a demo with made-up agents, requests, and usage at <http://127.0.0.1:8750>.

## How it works

```
 Claude Code ──hook──▶ scripts/claude-hook.mjs ──▶ Phonebox host (:8741) ◀──live stream── your phone
                                                     │
                     ~/.claude, ~/.codex logs ───────┘  (read-only)
```

**Approvals and questions.** Phonebox registers itself for the documented Claude Code hooks `PermissionRequest`, `PreToolUse` (for `AskUserQuestion` and `ExitPlanMode`), `Notification`, and `Stop`. When Claude asks for something, the hook hands the request to the host, and the host holds it while you decide on your phone.

- The host only holds a request **while a dashboard is open**. If no phone or browser has Phonebox open, the hook answers immediately and your terminal asks as usual.
- If you don't answer within **5 minutes** (the countdown on each request), Phonebox steps aside and the terminal decides. Change this with `PHONEBOX_WAIT_SECONDS=120 ./install.sh`.
- If you answer in the terminal first, the request disappears from the phone.
- **Allow for session** applies Claude Code's own suggested rule for the rest of that session. It never writes a permanent rule.

**Messages.** A message you send to an agent is handed over through the `Stop` hook when that agent's current turn ends, and the agent keeps working with it. Claude Code has no documented way for an outside program to wake an idle session. If an agent is idle, give it any prompt in its terminal and your queued message goes in when that turn ends.

**Usage limits.** Values come only from files on your computer. Phonebox never reads your login tokens.

| Provider | Source |
| --- | --- |
| Claude | `rate_limits` from Claude Code's status line. Phonebox wraps your existing status line and keeps showing it. |
| Codex | The newest `rate_limits` entry in `~/.codex/sessions/**/rollout-*.jsonl` |
| Anything else | `~/.phonebox-iphone/quotas.json` (see below) |

Once a window's reset time passes, it shows 0% until the provider reports again, so a stale number never warns about a limit that has already lifted.

```json
{
  "cursor": { "name": "Cursor", "windows": [{ "label": "Month", "usedPct": 42, "resetsAt": 1767225600 }] },
  "gemini": { "usedPct": 12, "note": "Pro plan" }
}
```

**Agents.** Claude Code sessions are read from `~/.claude/sessions` (live processes only), plus background jobs. Recent Codex sessions are shown too. They are view-only, because Codex has no hook that a phone could answer.

## Security

- The host only answers requests from loopback, private LAN ranges, and Tailscale (`100.64.0.0/10`). Requests from public addresses are refused.
- Pairing uses a one-time 8-character code that expires after 5 minutes and locks after 10 wrong tries. The QR link carries the code in the URL fragment, so it is never sent to a server log. A check code lets you confirm you're pairing with the right computer.
- Each paired phone gets a random token, stored only as a SHA-256 hash. You can remove a phone from the computer's pairing sheet, and a phone can unpair itself in Settings.
- The hook endpoint only accepts requests from this computer that carry a secret stored in `~/.phonebox-iphone/hook.token`.
- Traffic is plain HTTP on your LAN. Use it on a network you trust, or over Tailscale.

## Uninstall

```bash
npx tsx scripts/install-claude-hooks.ts --remove   # removes only Phonebox's hooks and restores your status line
npm run login:remove                               # if you used --login
rm -rf ~/.phonebox-iphone
```

## Development

```bash
npm install
npm run dev        # host on :8741 (serves dist/)
npx vite           # hot-reloading UI on :5317, proxies /api to the host
npm run demo       # fake data on :8750
npm test           # vitest
npm run typecheck
```

| Path | What it is |
| --- | --- |
| `server/hub.ts` | Pairing, snapshot, actions |
| `server/claude-desk.ts` | Holds hook requests until the phone answers |
| `server/usage.ts`, `shared/usage.ts` | Usage readers for Claude, Codex, and quotas.json |
| `shared/claude.ts` | Hook payload parsing, hook output, and settings merge |
| `web/src/app/` | The dashboard (React) |
| `web/src/styles.css` | All styling, built for landscape phones first |

Settings: `PHONEBOX_PORT` (default `8741`), `PHONEBOX_HOME` (default `~/.phonebox-iphone`), `PHONEBOX_WAIT_SECONDS` (default `300`).

## Credits

The desk-panel idea comes from [PhoneBox](https://github.com/ersinkoc/phonebox) by Ersin KOÇ (MIT). This project is an independent implementation focused on coding agents. MIT licensed.
