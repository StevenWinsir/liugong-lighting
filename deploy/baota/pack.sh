#!/usr/bin/env bash
# 把构建结果做成宝塔安装包，由 GitHub 的“宝塔安装包”流程在 npm run build 之后执行。
# 用法：deploy/baota/pack.sh 输出目录。需要 RELEASE 文件，以及构建时用的三个环境变量。
set -euo pipefail

out=$(mkdir -p "$1" && cd "$1" && pwd)
release=$(<RELEASE)
[[ $(uname -sm) == "Linux x86_64" ]] || { echo "只能在 Linux x64 上打包，依赖里有对应系统的程序" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
app=$work/app
mkdir -p "$app/src/db" "$app/deploy"

cp -r dist public assets package.json package-lock.json .npmrc .nvmrc .env.example next.config.ts RELEASE "$app/"
cp -r src/db/migrations "$app/src/db/"
cp -r deploy/baota deploy/nginx "$app/deploy/"
# 构建缓存只对下一次构建有用
mkdir "$app/.next" && tar -c --exclude=./cache --exclude=./dev -C .next . | tar -x -C "$app/.next"
npm --prefix "$app" ci --omit=dev --no-audit --no-fund

key_hash=$(printf '%s' "$NEXT_SERVER_ACTIONS_ENCRYPTION_KEY" | sha256sum | cut -d' ' -f1)
printf '{"APP_BASE_URL":"%s","COS_PUBLIC_DOMAIN":"%s","encryptionKeySha256":"%s"}\n' \
  "$APP_BASE_URL" "$COS_PUBLIC_DOMAIN" "$key_hash" >"$app/BUILD_INFO.json"

tar -czf "$out/liugong-$release.tar.gz" -C "$work" app
du -sh "$app" "$out/liugong-$release.tar.gz"
