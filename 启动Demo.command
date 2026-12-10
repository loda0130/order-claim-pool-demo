#!/bin/sh

PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:/opt/local/bin"
export PATH

if ! project_dir=$(CDPATH= cd -P "$(dirname "$0")" && pwd); then
  printf '%s\n' '无法定位项目目录。'
elif ! command -v node >/dev/null 2>&1 || ! node -e 'if (Number(process.versions.node.split(".")[0]) < 18) process.exit(1)'; then
  printf '%s\n' '需要 Node.js 18 或更高版本。安装或升级后请重试。'
elif node "$project_dir/launch.mjs"; then
  exit 0
fi

printf '%s' '按 Enter 关闭此窗口。'
IFS= read -r reply
exit 1
