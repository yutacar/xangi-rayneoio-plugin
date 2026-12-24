# xangi-rayneoio-plugin

[日本語](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md)

通过 RayNeo iO 连接自建的 [xangi](https://github.com/karaage0703/xangi) 服务器，实时查看回复、打开历史会话或切换模型。本仓库包含服务器扩展、WSS 网关和 xangi 主程序补丁。

## 从 Park Store 安装

**xangi-rayneoio 已在 Park Store 上架。** 可直接从商店安装，无需手动导入 RPK 文件。

1. 在 iPhone 上打开 RayNeo AI Glasses 应用，确认已连接 RayNeo iO。
2. 打开 Park Store，查找应用 `xangi-rayneoio`。
3. 在应用详情页安装，然后在 Park 中打开 `xangi-rayneoio`。

使用聊天功能需要自建 xangi 服务器并安装本插件。首次配置请从下方第 1 步开始。如果服务器和 WSS 网关已在运行，请直接前往第 5 步，填写服务器地址和设备令牌。

`xangi-rayneoio 0.11.3 → Tailscale → WSS :7443/xangi → xangi 127.0.0.1:18888 → xangi-rayneo-io 0.11.0`

## 1. 准备环境

- 在 Linux（例如树莓派）上运行 xangi 网页聊天，安装好 xangi CLI 和构建依赖。以下示例假设 xangi 的 Git 工作目录为 `~/xangi`。
- 准备 Node.js 22.18 或更高版本、npm、Git、OpenSSL 3 和 Tailscale CLI。将服务器和 iPhone 接入同一个 Tailscale 网络，仅允许需要的设备访问 TCP 7443。无需向公网开放端口。
- 补丁会修改 xangi 源码。请等待正在运行的任务完成，并备份本地更改和服务配置。

## 2. 在服务器上构建

```sh
cd "$HOME" &&
git clone https://github.com/yutacar/xangi-rayneoio-plugin.git &&
cd xangi-rayneoio-plugin &&
npm ci --prefix bridge &&
npm run build --prefix bridge &&
npm ci --prefix wss
```

## 3. 为 xangi 主程序应用补丁

[xangi · f747b48](https://github.com/karaage0703/xangi/commit/f747b4849ba4e7abe887b4ae1688c65dce62e984)

上方链接为基准提交。已安装 0.11.0 补丁时请跳至第 4 步。如果 `check` 失败，请检查源码版本和本地更改，不要强制应用。

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
./scripts/host-update.sh "$HOME/xangi" check &&
./scripts/host-update.sh "$HOME/xangi" apply
```

构建成功后，按平时的方式重启目标 xangi 服务，并确认可以打开网页聊天。

## 4. 注册扩展

请在**目标 xangi 的网页聊天**中请求通过命令行工具执行以下命令。此步骤依赖工具环境中的 `XANGI_TOOL_SERVER`。

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
./scripts/install.sh &&
node scripts/check.mjs --refresh
```

确认 `doctor` 返回 `ready`，未认证请求返回 401，已认证请求返回 200。`partial: true` 表示部分模型列表获取失败。

## 5. 启动 WSS 并配对

在服务器终端运行以下命令，并保持运行。

```sh
cd "$HOME/xangi-rayneoio-plugin" && node wss/start.mjs
```

在同一服务器上打开另一个私密终端检查连接。最后一条命令会显示设备令牌，请勿在聊天或共享屏幕中执行，也不要截图。

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
node scripts/check-wss.mjs &&
cat .rayneo-device-token
```

1. 打开 Park → xangi-rayneoio → 菜单 → 设置。
2. 将网关输出中以 `wss://` 开头的整行粘贴到服务器地址栏，包括空格和 64 位十六进制证书指纹。更改地址会清空令牌，请先填写地址。
3. 将设备令牌单独粘贴到令牌栏。选择保存并连接或仅本次连接。核对目标地址，发送一个简短问题以验证回复。
4. 令牌可用于访问会话。请勿将其放入网址或 Issue，配对后请清空剪贴板。

## 维护与故障排查

- **自动启动**　按 Ctrl+C 停止手动运行的 WSS，在仓库根目录执行一次 `sh wss/enable-user-service.sh`。使用 `systemctl --user status xangi-rayneo-wss` 查看状态。
- **连接失败**　依次执行 `node scripts/check.mjs` 和 `node scripts/check-wss.mjs`。WSS 固定转发至 `127.0.0.1:18888`。初始证书有效期为 365 天，更新后请使用新指纹重新配对。
- **从旧版升级**　保留旧目录，将第 4 步的 `./scripts/install.sh` 替换为 `./scripts/upgrade.sh "$HOME/xangi-rayneo-io-0.10.0"`，参数改为实际旧目录。已有的用户服务可用 `./scripts/wss-update.sh` 切换。
- **撤销主程序补丁**　全新安装时使用 `./scripts/host-update.sh "$HOME/xangi" undo`，从 0.10.0 升级时使用 `undo-100`。成功后重启 xangi。

## 开发测试

```sh
npm test --prefix bridge && npm test --prefix wss
```

[Third-party notices](THIRD_PARTY_NOTICES.md) · apps@shitada.net
