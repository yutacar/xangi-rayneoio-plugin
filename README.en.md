# xangi-rayneoio-plugin

[日本語](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md)

Connect RayNeo iO to your own [xangi](https://github.com/karaage0703/xangi) server to read streaming replies, reopen conversations and switch models. This repository contains the server extension, WSS gateway and xangi host patches.

## Install from the Park Store

**xangi-rayneoio is now available on the Park Store.** Install it directly from the store without manually importing an RPK file.

1. Open the RayNeo AI Glasses app on your iPhone and check that your RayNeo iO is connected.
2. Open the Park Store and look for `xangi-rayneoio`.
3. Install the app from its listing, then open `xangi-rayneoio` in Park.

To chat, you need your own xangi server with this plugin installed. For a new setup, start at step 1 below. If your server and WSS gateway are already running, go to step 5 to enter the server address and device token.

`xangi-rayneoio 0.11.3 → Tailscale → WSS :7443/xangi → xangi 127.0.0.1:18888 → xangi-rayneo-io 0.11.0`

## 1. Requirements

- A Linux host such as a Raspberry Pi running xangi Web Chat, with the xangi CLI and build dependencies installed. The commands assume a Git checkout at `~/xangi`.
- Node.js 22.18+, npm, Git, OpenSSL 3 and the Tailscale CLI. Connect the server and iPhone to the same tailnet. Allow TCP 7443 only from the required devices. No public port forwarding is needed.
- The patch changes xangi source files. Let pending jobs finish and back up local changes and service settings.

## 2. Build on the server

```sh
cd "$HOME" &&
git clone https://github.com/yutacar/xangi-rayneoio-plugin.git &&
cd xangi-rayneoio-plugin &&
npm ci --prefix bridge &&
npm run build --prefix bridge &&
npm ci --prefix wss
```

## 3. Patch the xangi host

[xangi · f747b48](https://github.com/karaage0703/xangi/commit/f747b4849ba4e7abe887b4ae1688c65dce62e984)

The link above is the base revision. Skip to step 4 if the 0.11.0 patch is already installed. If `check` fails, inspect the checkout and local changes before continuing. Never force the patch.

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
./scripts/host-update.sh "$HOME/xangi" check &&
./scripts/host-update.sh "$HOME/xangi" apply
```

After a successful build, restart the intended xangi service as usual and verify that Web Chat opens.

## 4. Register the extension

Ask **the target xangi Web Chat** to run these commands through its shell tool. This step requires its `XANGI_TOOL_SERVER` environment.

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
./scripts/install.sh &&
node scripts/check.mjs --refresh
```

Look for `ready` from `doctor`, 401 without authentication and 200 with authentication. `partial: true` means some model lists could not be retrieved.

## 5. Start WSS and pair

Run this in a server terminal and keep it running.

```sh
cd "$HOME/xangi-rayneoio-plugin" && node wss/start.mjs
```

Open a second private terminal on the same server to check connectivity. The last command displays the device token. Keep it out of chats, screenshots and shared terminals.

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
node scripts/check-wss.mjs &&
cat .rayneo-device-token
```

1. Open Park → xangi-rayneoio → Menu → Settings.
2. Paste the entire line starting with `wss://` from the gateway terminal into the server address field. Include the space and 64-digit certificate fingerprint. Changing the address clears the token.
3. Paste only the device token into its own field. Save and connect or connect once. Verify the destination and send a short question.
4. The token grants access to conversations. Keep it out of URLs and issues, and clear the clipboard after pairing.

## Operations and troubleshooting

- **Autostart** — Stop manual WSS with Ctrl+C, then run `sh wss/enable-user-service.sh` once from the repository root. Check `systemctl --user status xangi-rayneo-wss`.
- **Connection issues** — Run `node scripts/check.mjs` followed by `node scripts/check-wss.mjs`. WSS forwards to a fixed `127.0.0.1:18888`. The initial certificate lasts 365 days. Pair again with the new fingerprint after renewal.
- **Upgrade** — Keep the old directory. In step 4 replace `./scripts/install.sh` with `./scripts/upgrade.sh "$HOME/xangi-rayneo-io-0.10.0"`, substituting your old path. Switch an existing user service with `./scripts/wss-update.sh`.
- **Revert the host patch** — Run `./scripts/host-update.sh "$HOME/xangi" undo` for a fresh installation or use `undo-100` for an upgrade from 0.10.0. Restart xangi after success.

## Development tests

```sh
npm test --prefix bridge && npm test --prefix wss
```

[Third-party notices](THIRD_PARTY_NOTICES.md) · apps@shitada.net
