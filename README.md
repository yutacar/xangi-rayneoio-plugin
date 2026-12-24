# xangi-rayneoio-plugin

[日本語](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md)

RayNeo iO から自分の [xangi](https://github.com/karaage0703/xangi) に接続し、応答をリアルタイムに読んだり、過去の会話を開いたり、モデルを切り替えたりできます。ここにはサーバー側の拡張、WSS ゲートウェイ、xangi 本体用パッチが含まれます。

## Park Store からインストール

**xangi-rayneoio が Park Store で公開されました。** アプリはストアから直接インストールできます。RPK ファイルの手動インポートは不要です。

1. iPhone で RayNeo AI Glasses アプリを開き、RayNeo iO が接続されていることを確認します。
2. Park Store を開き、アプリ名 `xangi-rayneoio` を探します。
3. アプリの詳細画面からインストールし、Park で `xangi-rayneoio` を開きます。

会話には、ご自身の xangi サーバーとこのプラグインが必要です。初めての方は手順 1 から進めてください。サーバーと WSS の設定が済んでいる方は、手順 5 で接続先と端末トークンを登録してください。

`xangi-rayneoio 0.11.3 → Tailscale → WSS :7443/xangi → xangi 127.0.0.1:18888 → xangi-rayneo-io 0.11.0`

## 1. 準備

- Linux（例 Raspberry Pi）で xangi の Web チャットが動作し、CLI とビルド用依存関係が導入済みであること。以下は本体の Git 作業ディレクトリが `~/xangi` の例です。
- Node.js 22.18 以上、npm、Git、OpenSSL 3、Tailscale CLI を用意します。サーバーと iPhone を同じ Tailscale ネットワークに接続し、必要な端末からだけ TCP 7443 を許可します。インターネットへのポート開放は不要です。
- パッチは本体を変更します。処理の終了を待ち、本体の変更とサービス設定をバックアップしてください。

## 2. サーバーでビルド

```sh
cd "$HOME" &&
git clone https://github.com/yutacar/xangi-rayneoio-plugin.git &&
cd xangi-rayneoio-plugin &&
npm ci --prefix bridge &&
npm run build --prefix bridge &&
npm ci --prefix wss
```

## 3. xangi 本体にパッチを適用

[xangi · f747b48](https://github.com/karaage0703/xangi/commit/f747b4849ba4e7abe887b4ae1688c65dce62e984)

上記が基準コミットです。すでに 0.11.0 のパッチを適用済みなら手順 4 に進みます。`check` が失敗したら強制適用せず、対象のソースと変更点を確認してください。

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
./scripts/host-update.sh "$HOME/xangi" check &&
./scripts/host-update.sh "$HOME/xangi" apply
```

ビルド成功後、普段のサービス管理方法で対象の xangi を再起動し、Web チャットが開くことを確認します。

## 4. 拡張を登録

**対象の xangi の Web チャット**で、次のコマンドをツールとして実行するよう依頼します。`XANGI_TOOL_SERVER` が必要です。

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
./scripts/install.sh &&
node scripts/check.mjs --refresh
```

`doctor` が `ready`、認証なしで 401、認証ありで 200 なら接続できています。`partial: true` は一部のモデル一覧を取得できなかったことを示します。

## 5. WSS を起動してペアリング

サーバーの端末で起動し、そのままにします。

```sh
cd "$HOME/xangi-rayneoio-plugin" && node wss/start.mjs
```

別の信頼できる端末で、同じサーバーにログインして接続を確認します。最後の行で端末トークンを表示するので、チャットや共有画面では実行しないでください。

```sh
cd "$HOME/xangi-rayneoio-plugin" &&
node scripts/check-wss.mjs &&
cat .rayneo-device-token
```

1. Park → xangi-rayneoio → メニュー → 設定を開きます。
2. 起動時に表示された `wss://` から始まる行全体（URL、半角空白、64桁の証明書指紋）を「接続先を貼り付け」で入力します。接続先の変更時にはトークンが消えるため、先に設定します。
3. トークンだけを「トークンを貼り付け」で入力し、「保存して接続」または「今回のみ」を選びます。接続先を照合し、短い質問で応答を確認します。
4. トークンで会話にアクセスできます。URL や Issue に含めず、コピー後はクリップボードを消去してください。

## 運用とトラブル対処

- **自動起動**　手動の WSS を Ctrl+C で停止し、プラグイン直下で `sh wss/enable-user-service.sh` を一度実行します。確認は `systemctl --user status xangi-rayneo-wss`。
- **接続できない場合**　`node scripts/check.mjs` → `node scripts/check-wss.mjs` の順に確認します。WSS の転送先は固定で `127.0.0.1:18888` です。証明書は初回から365日間有効です。更新後は新しい指紋で再ペアリングします。
- **旧版から更新**　旧フォルダーを残し、手順 4 の `./scripts/install.sh` を `./scripts/upgrade.sh "$HOME/xangi-rayneo-io-0.10.0"` に置き換えます。引数は実際の旧フォルダーです。既存のユーザーサービスは `./scripts/wss-update.sh` で切り替えます。
- **本体パッチの取り消し**　新規適用なら `./scripts/host-update.sh "$HOME/xangi" undo`、0.10.0 からなら `undo-100` を使い、成功後に本体を再起動します。

## 開発用テスト

```sh
npm test --prefix bridge && npm test --prefix wss
```

[Third-party notices](THIRD_PARTY_NOTICES.md) · apps@shitada.net
