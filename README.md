# SecretHome2

動画と画像をアップロードし、ルーム単位で閲覧・管理する個人利用向けのWebアプリケーションです。自宅サーバー上で動かし、信頼できるローカルネットワークからのみ利用することを前提としています。

## 構成

本番環境では、すべてのサービスをDocker Composeで起動します。LANへポートを公開するのはNginxだけです。

```text
LAN内のブラウザー
        |
        v
Nginxコンテナ :80
  |-- /                 -> Next.jsコンテナ :3000 ---------+
  |-- /file-api/*       -> Rustコンテナ :20080 -----------+-> PostgreSQLコンテナ :5432
  |                           |                               メタデータ
  |                           `------------------------------> ./data/contents
  `-- /files/*          -> Nginxが直接配信（読み取り専用） --> 動画・画像ファイル
```

| パス | 役割 |
| --- | --- |
| `main/` | Next.js 16の参照UI、upload sessionクライアント、Drizzle ORMのスキーマとseed |
| `main/drizzle/` | Git管理するDrizzleのSQLマイグレーションとスキーマ履歴 |
| `backend/` | Rust/Actix WebのファイルAPI、画像保存、FFmpegによるMP4変換 |
| `backend/.sqlx/` | 本番Dockerビルドで使うSQLxのオフライン検証メタデータ |
| `dockerfiles/main/` | Next.js本番イメージ |
| `dockerfiles/backend/` | RustバックエンドとFFmpegを含む本番イメージ |
| `dockerfiles/nginx/` | 同一オリジン化するリバースプロキシと`/files/`の静的配信 |
| `scripts/` | 1コマンドで本番更新するデプロイスクリプト |
| `compose.yaml` | PostgreSQL、Next.js、Rust、Nginxの本番構成 |
| `compose.dev.yaml` | 開発用PostgreSQLと`/files/`配信用Nginxを起動する構成 |

メタデータは`./data/db`、実ファイルは`./data/contents`へ永続化されます。upload/updateとDB確定はRustがupload session単位で処理し、成功するまでcreateの`contents`作成やupdate対象の変更を行いません。変換中の一時ファイルはバックエンドコンテナ内の`/data/tmp`へ保存され、再起動時に未完了sessionを`interrupted`失敗へ変更して破棄します。

動画はMP4、MOV、WebMを受け付け、新しくアップロードした動画は再生用のMP4を1本だけ保存します。先頭側に再生用の索引があり、映像が8-bit 4:2:0のH.264、音声がAAC-LCまたは音声なしの互換MP4はそのまま保存します。それ以外はMP4へリマックスし、互換性のない映像・音声トラックだけを再エンコードします。変換時は最初の映像・音声トラックを使用し、ダウンロードでは保存されたMP4を取得できます。画像はJPEG、PNG、WebP、GIFを元形式で保存し、SVGは受け付けません。

## 開発環境

必要なものはNode.js 26、pnpm 10.32.1、Rust、Docker Compose、FFmpegです。

1. `backend/example.env`を`backend/.env`へコピーします。
2. 依存関係をインストールします。

   ```bash
   npm install --global pnpm@10.32.1
   pnpm install --frozen-lockfile
   ```

3. PostgreSQLと`/files/`配信用のNginxを起動します。

   ```bash
   docker compose -f compose.dev.yaml up -d
   ```

4. 初回だけDBスキーマとseedを反映します。

   ```bash
   cd main
   pnpm run db:migrate
   pnpm run seed
   ```

5. 別々のターミナルでバックエンドとフロントエンドを起動します。

   ```bash
   cd backend
   cargo run
   ```

   ```bash
   cd main
   pnpm run dev
   ```

開発時は`NEXT_PUBLIC_FILE_API_URL=http://localhost:20080/file-api`を使用し、Rust側の`ALLOWED_ORIGIN=http://localhost:3000`だけをCORS許可します。本番はNginx配下の`/file-api`を使用する同一オリジン構成です。

コンテンツ一覧のSSRでは、Next.jsサーバーから一覧とサイドバーのタグ集計をそれぞれRustの内部APIで取得します。開発時の接続先は既定で`http://127.0.0.1:20080`です。Rustのポートを変更した場合は、Next.jsの`BACKEND_INTERNAL_URL`に接続先を設定してください。本番はCompose内の`http://backend:20080`に接続します。

保存済みファイルは開発時も本番と同じ`dockerfiles/nginx/default.conf`で、`NEXT_PUBLIC_FILES_URL=http://localhost:20081/files`から配信します。`default.conf`を変更したら`docker compose -f compose.dev.yaml restart nginx`で反映します。

### DBスキーマを変更する

`main/src/db/schema.ts`を変更したら、SQLマイグレーションを生成して内容をレビューし、開発DBへ適用します。

```bash
cd main
pnpm run db:generate --name=add-content-description
git diff -- drizzle
pnpm run db:check
pnpm run db:migrate
```

生成された`main/drizzle/`はスキーマ変更と一緒にGitへコミットしてください。一度共有環境や本番へ適用したマイグレーションは編集せず、修正用の新しいマイグレーションを追加します。

以前の`drizzle-kit push`で作成した開発DBにはマイグレーション履歴がありません。移行前の開発データが不要なら、最初の1回だけ既存DBを退避して空のDBから初期化します。

```bash
docker compose -f compose.dev.yaml down
mv data/db data/db.before-migrations
mkdir -p data/db
docker compose -f compose.dev.yaml up -d

cd main
pnpm run db:migrate
pnpm run seed
```

`data/db.before-migrations`は新しいDBの動作確認後に不要なら削除できます。

### SQLxのコンパイル時検証

バックエンドのDB統合テストは`backend/.env`の`DATABASE_URL`へ接続し、一時テストDBへ全migrationを適用します。`cargo test`の前に開発用PostgreSQLを起動してください。通常の`cargo check`はDB接続なしでも実行できます。

`query!`または`query_scalar!`を追加した場合は、SQLx CLI 0.9.0を用意し、実DBに対する検証後に本番Dockerビルド用メタデータを更新します。

```bash
cargo install sqlx-cli --version 0.9.0 --locked \
  --no-default-features --features rustls,postgres

cd backend
cargo check
cargo sqlx prepare -- --bin backend
git add .sqlx
```

生成された`backend/.sqlx/`はGitへコミットしてください。Dockerビルドでは`SQLX_OFFLINE=true`を設定し、このメタデータを使って実DBへ接続せずに同じSQLと型を検証します。メタデータが古い、または不足している場合はDockerビルドが失敗します。

GitHub Actionsではマイグレーション履歴の整合性を検証し、空のPostgreSQLへ全マイグレーションを適用してから`cargo sqlx prepare --check -- --bin backend`を実行します。マイグレーションが不足している、またはSQLxメタデータを更新していない場合、pushおよびPull Requestのチェックが失敗します。

## 本番デプロイ前の注意事項

Composeによる起動、LAN内の別端末からのアップロード、サムネイル取得、永続化、ヘルスチェックに必要な設定は含まれています。ただし、次のセキュリティ・運用機能は未実装または不十分です。

- `/admin`、`/[roomId]/manager`、ファイルAPIに認証・認可がありません。ルームのアクセスキーも認証セッションを作らず、ルームURLを知っていれば直接アクセスできます。
- seedが作る`admin`パスワードは現在の認証処理には使われていません。
- Drizzleのマイグレーションは自動ロールバックされません。適用前に生成SQLをレビューし、本番DBをバックアップしてください。
- バックアップの自動実行と復元試験は用意されていません。
- Nginx設定はHTTPのみです。LAN内でも通信を暗号化する場合は、証明書とHTTPS設定を追加してください。
- upload sessionの状態はDBへ保存されますが、画面更新やバックエンド再起動後のアップロード再開は提供しません。画面更新などで送信が止まった場合は、管理画面の「最近の処理」からキャンセルして新しいsessionで送信してください。`interrupted`になった場合も最初から再送信します。

完全に信頼できるLANへファイアウォールで限定する場合でも、管理・削除機能が無防備であることを理解した上で運用してください。信頼できない端末が1台でもあるネットワークでは、認証・認可の実装をデプロイ条件としてください。

## 本番デプロイ

### 1. 前提ソフトウェア

サーバーへ次をインストールします。Node.js、Rust、pnpm、FFmpeg、Nginxはコンテナに含まれるため、ホストへのインストールは不要です。

- Git
- Docker Engine
- Docker Compose plugin
- `flock`（通常はLinuxの`util-linux`パッケージに含まれます）

リポジトリを任意の場所へ配置します。

```bash
git clone <repository-url> /opt/secrethome
cd /opt/secrethome
```

### 2. 本番用の環境変数を設定する

サンプルをコピーし、Git管理外の`.env.production`を作成します。

```bash
cp .env.production.example .env.production
chmod 600 .env.production
mkdir -p data/db data/contents
```

少なくとも次の値を変更してください。

```dotenv
# 可能なら自宅サーバーのLAN側IPを指定する。全NICで待ち受ける場合は0.0.0.0
HTTP_BIND_ADDRESS=192.168.1.10
HTTP_PORT=80

# デプロイを実行するホストユーザーのid -uとid -g
APP_UID=1000
APP_GID=1000

POSTGRES_USER=secrethome
POSTGRES_PASSWORD=<長くランダムなパスワード>
POSTGRES_DB=secrethome

# ホスト名はComposeサービス名のpostgresを使う
DATABASE_URL=postgres://secrethome:<URLエンコード済みパスワード>@postgres:5432/secrethome
RUST_LOG=info
```

`POSTGRES_PASSWORD`と`DATABASE_URL`内のパスワードは同じ値です。パスワードに`@`、`:`、`/`などURLで特別な意味を持つ文字を含める場合、`DATABASE_URL`側だけパーセントエンコードしてください。

`APP_UID`と`APP_GID`には、それぞれサーバー上で`id -u`と`id -g`を実行して表示される値を指定します。バックエンドコンテナがこのユーザーとして動作するため、`./data/contents`をホストからも管理しやすくなります。

`./data/db`を初期化した後にenvファイルだけを変更しても、既存DBユーザーのパスワードは変わりません。変更時はDB内のロールパスワードも更新し、`DATABASE_URL`と一致させてください。

### 3. イメージをビルドする

```bash
docker compose --env-file .env.production build
```

### 4. DBを初期化する

アップロードセッション導入前の環境から切り替える場合は、空のDBとメディア保存領域を用意してください。

PostgreSQLを起動します。

```bash
docker compose --env-file .env.production up -d postgres
docker compose --env-file .env.production ps
```

PostgreSQLが`healthy`になったら、初期マイグレーションとseedを反映します。

```bash
docker compose --env-file .env.production run --rm main pnpm run db:migrate
docker compose --env-file .env.production run --rm main pnpm run seed
```

`db:migrate`は未適用のマイグレーションだけを実行するため、再実行できます。`seed`は初回だけ実行してください。

### 5. 全サービスを起動する

```bash
docker compose --env-file .env.production up -d
docker compose --env-file .env.production ps
```

`postgres`、`backend`、`main`、`nginx`がすべて`running`または`healthy`になったことを確認します。起動ログは次のコマンドで確認できます。

```bash
docker compose --env-file .env.production logs --tail=100
docker compose --env-file .env.production logs -f backend main nginx
```

### 6. 動作確認する

サーバー自身またはLAN内の端末から、設定したIPとポートへアクセスします。

```bash
curl --fail http://<server-lan-ip>:<HTTP_PORT>/healthz
```

ブラウザーから次も確認してください。

1. `/admin`で動画用または画像用ルームを作成できる。
2. LAN内の別端末でアクセスキーからルームへ移動できる。
3. サムネイルと動画または画像をアップロードできる。
4. 処理が完了した動画のMP4を再生・シーク・ダウンロードできる。
5. `docker compose restart`後もDBとアップロード済みファイルが残る。

## 停止と削除

コンテナだけを停止する場合は、次を実行します。

```bash
docker compose --env-file .env.production stop
```

コンテナとネットワークを削除しても、bind mountしている`./data`のデータは残ります。

```bash
docker compose --env-file .env.production down
```

> `down`や`down -v`では`./data`は削除されません。ただし、ホスト上で`./data/db`または`./data/contents`を削除すると本番データを失うため注意してください。

## 更新

本番サーバーのリポジトリで次の1コマンドを実行します。

```bash
./scripts/update.sh
```

スクリプトは多重実行と未コミットのtracked fileを検出し、`git pull --ff-only`、イメージのビルド、アプリ停止、PostgreSQLバックアップ、未適用マイグレーション、全サービスのhealth確認を順番に実行します。ビルド中は既存アプリを停止しないため、停止時間はバックアップとマイグレーション、再起動の間だけです。

DB変更がないリリースでもマイグレーションは何も変更せず正常終了します。バックアップは`backups/<日時>-<commit>/postgres.dump`へ保存され、Git管理から除外されます。マイグレーション開始前に失敗した場合は以前のアプリコンテナを再起動します。開始後に失敗した場合はDBとの不整合を避けるため旧コンテナを自動起動せず、状態と確認用コマンドを表示します。

すでに目的のcommitをcheckout済みで、`git pull`せず再デプロイする場合は次を実行します。

```bash
./scripts/deploy.sh
```

別のenvファイルやバックアップ先を使う場合はオプションで指定できます。

```bash
./scripts/update.sh \
  --env-file .env.production \
  --backup-dir /mnt/backups/secrethome \
  --wait-timeout 300
```

アップロードファイルは大容量になるため、更新スクリプトでは毎回バックアップしません。下記の手動バックアップまたはrestic、Borgなどによる定期バックアップを別途設定してください。

## バックアップ

バックアップ先を作ります。

```bash
mkdir -p backups
```

PostgreSQLは`pg_dump`で論理バックアップします。

```bash
docker compose --env-file .env.production exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > backups/postgres.sql
```

アップロードファイルはホスト上の`./data/contents`をアーカイブします。

```bash
tar czf backups/media-data.tar.gz -C data contents
```

バックアップはサーバーとは別の媒体にもコピーし、定期的に復元できることを確認してください。
