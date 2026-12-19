#!/bin/zsh
# Cloudflare Pagesへのデプロイ。git管理下のファイルのみを展開してから上げることで、
# testdata/dumps/ 等の個人データ（gitignore済み）を絶対に含めない。
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT="gekichumai-card-3e325b"
# トークンに複数アカウントが紐づくとwranglerがアカウントを選べないため必須。
# IDは公開リポジトリに置かない方針なので、環境変数で渡す:
#   CLOUDFLARE_ACCOUNT_ID=<id> ./bin/deploy.sh  （idはCloudflareダッシュボードのURLに表示される）
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID を設定してください（例: CLOUDFLARE_ACCOUNT_ID=<id> ./bin/deploy.sh）}"
export CLOUDFLARE_ACCOUNT_ID
DIR="$(mktemp -d)"
git archive HEAD | tar -x -C "$DIR"
# 既定は本番（main）。プレビューに出すときは DEPLOY_BRANCH=<ブランチ名> を付ける
# （URLは https://<ブランチ名>.gekichumai-card-3e325b.pages.dev ）
BRANCH="${DEPLOY_BRANCH:-main}"
MISE_NODE_VERSION=22.22.0 npx wrangler pages deploy "$DIR" --project-name="$PROJECT" --branch="$BRANCH"
rm -rf "$DIR"
