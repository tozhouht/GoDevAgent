#!/usr/bin/env bash
# 把全部 SKILL.md 合并为单文件系统提示词，供无文件读取能力的 Harness/API 使用
# 用法：bash adapters/build-combined.sh  →  生成 adapters/COMBINED-PROMPT.md
#
# 合并算法只有一份实现：bin/lib/combined.mjs（本脚本只是调用它）。
# CLI 的 prompt 子命令与 scripts/validate-skills.mjs 复用同一模块，
# 因此不会出现「两处算法不一致」或「改了 SKILL 忘了重跑」的漂移。
#
# 源 Skill 变更后重跑本脚本即可，勿手改生成文件。
set -euo pipefail

# 本脚本位于 <仓库根>/sd-agent-team/adapters/
here="$(cd "$(dirname "$0")" && pwd)"
pack_dir="$(cd "$here/.." && pwd)"          # sd-agent-team/
repo_root="$(cd "$pack_dir/.." && pwd)"     # 仓库根（含 bin/cli.mjs）
out="$pack_dir/adapters/COMBINED-PROMPT.md"

if ! command -v node >/dev/null 2>&1; then
  echo "错误：需要 Node.js ≥ 18 才能生成合并提示词" >&2
  exit 1
fi

if [ ! -f "$repo_root/bin/cli.mjs" ]; then
  echo "错误：找不到 $repo_root/bin/cli.mjs（合并算法唯一实现在 bin/lib/combined.mjs）" >&2
  echo "若这是从 npm 安装的包，请改用：npx godevagent prompt <目录>" >&2
  exit 1
fi

node "$repo_root/bin/cli.mjs" prompt "$pack_dir/adapters"

if [ ! -f "$out" ]; then
  echo "错误：未生成 $out" >&2
  exit 1
fi
echo "已生成 $out（$(wc -l < "$out" | tr -d ' ') 行）"
