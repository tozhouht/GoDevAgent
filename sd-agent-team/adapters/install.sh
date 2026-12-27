#!/usr/bin/env bash
# SD Agent Team 自动安装脚本
# 探测本机已安装的 Agent 工具，按各工具的约定自动安装 Skill 包
#
# 用法：
#   bash adapters/install.sh                # 探测并安装到所有检测到的工具（用户级）
#   bash adapters/install.sh --dry-run      # 只预览会做什么，不实际写入
#   bash adapters/install.sh --only claude,codex   # 只安装到指定工具
#   bash adapters/install.sh --project /path/to/repo  # 安装为项目级（写入项目目录）
#
# 安全性：
#   - 已有的 AGENTS.md / GEMINI.md 一律按标记块维护，块外内容绝不改动
#   - 替换已存在的技能目录前，旧内容备份为 <目录>.bak
#   - 角色清单从实际目录读取，不硬编码（加角色无需改脚本）
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="${HOME:-$(cd ~ && pwd)}"
MARKER_BEGIN="<!-- SD-AGENT-TEAM:BEGIN (auto-generated, do not edit inside) -->"
MARKER_END="<!-- SD-AGENT-TEAM:END -->"

# 角色目录清单以实际目录为准
AGENTS=""
for d in "$SRC"/[0-9][0-9]-*/; do
  [ -d "$d" ] || continue
  [ -f "$d/SKILL.md" ] || continue
  AGENTS="$AGENTS $(basename "$d")"
done
if [ -z "$AGENTS" ]; then
  echo "错误：$SRC 下没有找到任何角色目录（形如 00-xxx/SKILL.md）" >&2
  exit 1
fi

DRY=0; ONLY=""; PROJECT=""; CUSTOM_SKILLS=""; CUSTOM_AGENTS=""; CUSTOM_PROMPT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --only) ONLY="$2"; shift ;;
    --project) PROJECT="$2"; shift ;;
    --skills-to) CUSTOM_SKILLS="$2"; shift ;;
    --agents-to) CUSTOM_AGENTS="$2"; shift ;;
    --prompt-to) CUSTOM_PROMPT="$2"; shift ;;
    *) echo "未知参数: $1（用 --help 思路：bash install.sh 不带参数即安装全部）"; exit 1 ;;
  esac; shift
done
want() { [ -z "$ONLY" ] && return 0; case ",$ONLY," in *",$1,"*) return 0;; esac; return 1; }
has_cmd() { command -v "$1" >/dev/null 2>&1; }
act() { if [ "$DRY" = "1" ]; then echo "  [dry-run] $*"; else echo "  [install] $*"; eval "$@"; fi; }

# 同步一个目录：一致跳过，不一致先备份为 <target>.bak 再覆盖（绝不静默删除用户改动）
sync_dir() {  # $1=源目录 $2=目标目录
  local src="$1" target="$2" bak
  if [ "$DRY" = "1" ]; then
    echo "  [dry-run] sync '$src' → '$target'"
    return
  fi
  mkdir -p "$(dirname "$target")"
  if [ -d "$target" ]; then
    if diff -rq "$src" "$target" >/dev/null 2>&1; then
      echo "  [skip] $(basename "$target") 已是最新"
      return
    fi
    bak="$target.bak"
    rm -rf "$bak"
    mv "$target" "$bak"
    echo "  [warn] $(basename "$target") 原有内容已备份到 $bak"
  fi
  cp -r "$src" "$target"
  echo "  [install] installed $target"
}

install_skills_dir() {  # $1=目标 skills 目录
  local dest="$1"
  if [ "$DRY" != "1" ]; then mkdir -p "$dest"; fi
  for a in $AGENTS; do
    sync_dir "$SRC/$a" "$dest/$a"
  done
}

# 去掉首尾空行（与 CLI 的 .trim() 行为一致，避免两个安装器生成的块互相判定「需更新」）
trim_blank_lines() {
  awk '{lines[NR]=$0} END{n=NR; while(n>0 && lines[n] ~ /^[[:space:]]*$/) n--; s=1; while(s<=n && lines[s] ~ /^[[:space:]]*$/) s++; for(i=s;i<=n;i++) print lines[i]}'
}

# 生成安装块内容（含 Skill 包位置引用），输出到 stdout
emit_block() {  # $1=引用路径
  printf '%s\n\n' "$MARKER_BEGIN"
  tr -d '\r' < "$SRC/adapters/AGENTS.md" | trim_blank_lines
  printf '\n**Skill 包位置：** `%s`\n\n%s\n' "$1" "$MARKER_END"
}

append_block() {  # $1=目标AGENTS.md $2=包路径引用
  local f="$1" ref="$2"
  local tmp; tmp="$HOME_DIR/.sd-agent-block.tmp"
  emit_block "$ref" > "$tmp"

  if [ -f "$f" ] && grep -q "SD-AGENT-TEAM:BEGIN" "$f" 2>/dev/null; then
    if ! grep -q "SD-AGENT-TEAM:END" "$f" 2>/dev/null; then
      echo "  [warn] $f 含 BEGIN 但缺 END 标记，未改动，请手动检查"
      rm -f "$tmp"; return
    fi
    local cur head tail out
    cur="$HOME_DIR/.sd-agent-block.cur"
    head="$HOME_DIR/.sd-agent-block.head"
    tail="$HOME_DIR/.sd-agent-block.tail"
    out="$HOME_DIR/.sd-agent-block.out"
    awk 'index($0,"SD-AGENT-TEAM:BEGIN"){f=1} f{print} index($0,"SD-AGENT-TEAM:END"){exit}' "$f" > "$cur"
    if cmp -s "$tmp" "$cur"; then
      echo "  [skip] $f 安装块已是最新"
      rm -f "$tmp" "$cur"; return
    fi
    if [ "$DRY" = "1" ]; then
      echo "  [dry-run] update block → $f"
      rm -f "$tmp" "$cur"; return
    fi
    awk 'index($0,"SD-AGENT-TEAM:BEGIN"){exit} {print}' "$f" > "$head"
    awk 'index($0,"SD-AGENT-TEAM:END"){f=1; next} f{print}' "$f" > "$tail"
    cat "$head" "$tmp" "$tail" > "$out"
    mv "$out" "$f"
    echo "  [install] updated block → $f（块外内容未改动）"
    rm -f "$tmp" "$cur" "$head" "$tail"
    return
  fi

  if [ "$DRY" = "1" ]; then
    echo "  [dry-run] append block → $f"
    rm -f "$tmp"; return
  fi
  mkdir -p "$(dirname "$f")"
  if [ -f "$f" ]; then
    printf '\n' >> "$f"
    cat "$tmp" >> "$f"
    echo "  [install] appended block → $f"
  else
    cp "$tmp" "$f"
    echo "  [install] created $f"
  fi
  rm -f "$tmp"
}

# Cursor 规则必须带 frontmatter 才会被加载
write_cursor_rule() {  # $1=目标 .mdc 文件 $2=包路径引用
  local f="$1" ref="$2"
  local tmp; tmp="$HOME_DIR/.sd-agent-cursor.tmp"
  {
    printf -- '---\n'
    printf 'description: SD Agent Team 研发流水线（自动生成，勿手改；改 Skill 后重跑安装器）\n'
    printf 'globs:\n'
    printf 'alwaysApply: true\n'
    printf -- '---\n\n'
    emit_block "$ref"
  } > "$tmp"

  if [ -f "$f" ] && grep -q "SD-AGENT-TEAM:BEGIN" "$f" 2>/dev/null; then
    if ! grep -q "SD-AGENT-TEAM:END" "$f" 2>/dev/null; then
      echo "  [warn] $f 含 BEGIN 但缺 END 标记，未改动，请手动检查"
      rm -f "$tmp"; return
    fi
    local cur head tail out
    cur="$HOME_DIR/.sd-agent-cursor.cur"
    head="$HOME_DIR/.sd-agent-cursor.head"
    tail="$HOME_DIR/.sd-agent-cursor.tail"
    out="$HOME_DIR/.sd-agent-cursor.out"
    awk 'index($0,"SD-AGENT-TEAM:BEGIN"){f=1} f{print} index($0,"SD-AGENT-TEAM:END"){exit}' "$f" > "$cur"
    if cmp -s "$tmp" "$cur"; then
      echo "  [skip] $f 已是最新"
      rm -f "$tmp" "$cur"; return
    fi
    if [ "$DRY" = "1" ]; then
      echo "  [dry-run] update cursor rule → $f"
      rm -f "$tmp" "$cur"; return
    fi
    # 保留 frontmatter（若有）与块外内容，只替换标记块
    awk 'index($0,"SD-AGENT-TEAM:BEGIN"){exit} {print}' "$f" > "$head"
    awk 'index($0,"SD-AGENT-TEAM:END"){f=1; next} f{print}' "$f" > "$tail"
    awk 'index($0,"SD-AGENT-TEAM:BEGIN"){f=1} f{print} index($0,"SD-AGENT-TEAM:END"){exit}' "$f" > "$cur"
    {
      cat "$head"
      printf -- '---\ndescription: SD Agent Team 研发流水线（自动生成，勿手改；改 Skill 后重跑安装器）\nglobs:\nalwaysApply: true\n---\n\n'
      sed -n '/SD-AGENT-TEAM:BEGIN/,/SD-AGENT-TEAM:END/p' "$tmp"
      cat "$tail"
    } > "$out"
    mv "$out" "$f"
    echo "  [install] updated cursor rule → $f"
    rm -f "$tmp" "$cur" "$head" "$tail"
    return
  fi

  if [ "$DRY" = "1" ]; then
    echo "  [dry-run] write cursor rule → $f"
    rm -f "$tmp"; return
  fi
  mkdir -p "$(dirname "$f")"
  if [ -f "$f" ]; then
    local bak="$f.bak"
    rm -f "$bak"
    mv "$f" "$bak"
    echo "  [warn] $f 原有内容已备份到 $bak"
  fi
  cp "$tmp" "$f"
  echo "  [install] wrote $f"
  rm -f "$tmp"
}

echo "=========================================="
echo "SD Agent Team 安装器 (源: $SRC)"
echo "角色: $(echo $AGENTS | wc -w | tr -d ' ') 个"
[ "$DRY" = "1" ] && echo "模式: DRY-RUN 预览"
[ -n "$PROJECT" ] && echo "模式: 项目级 → $PROJECT"
echo "=========================================="
detected=""

# ---------- 1. Claude Code ----------
if want claude && { [ -d "$HOME_DIR/.claude" ] || has_cmd claude; }; then
  detected="$detected claude"
  echo "[claude] Claude Code 检测到 → 安装到 ~/.claude/skills/"
  install_skills_dir "$HOME_DIR/.claude/skills"
fi

# ---------- 2. WorkBuddy ----------
if want workbuddy && [ -d "$HOME_DIR/.workbuddy/skills" ]; then
  detected="$detected workbuddy"
  echo "[workbuddy] WorkBuddy 检测到 → 安装到 ~/.workbuddy/skills/"
  install_skills_dir "$HOME_DIR/.workbuddy/skills"
fi

# ---------- 3. Codex ----------
if want codex && { [ -d "$HOME_DIR/.codex" ] || has_cmd codex; }; then
  detected="$detected codex"
  echo "[codex] Codex 检测到 → 维护引用块 ~/.codex/AGENTS.md"
  append_block "$HOME_DIR/.codex/AGENTS.md" "$SRC"
fi

# ---------- 4. OpenCode ----------
if want opencode && { [ -d "$HOME_DIR/.config/opencode" ] || has_cmd opencode; }; then
  detected="$detected opencode"
  echo "[opencode] OpenCode 检测到 → 维护引用块 ~/.config/opencode/AGENTS.md"
  append_block "$HOME_DIR/.config/opencode/AGENTS.md" "$SRC"
fi

# ---------- 5. Gemini CLI ----------
if want gemini && { [ -d "$HOME_DIR/.gemini" ] || has_cmd gemini; }; then
  detected="$detected gemini"
  echo "[gemini] Gemini CLI 检测到 → 维护引用块 ~/.gemini/GEMINI.md"
  append_block "$HOME_DIR/.gemini/GEMINI.md" "$SRC"
fi

# ---------- 6. Cursor（仅项目级有意义）----------
if want cursor && [ -d "$HOME_DIR/.cursor" ]; then
  detected="$detected cursor"
  if [ -n "$PROJECT" ]; then
    echo "[cursor] Cursor 检测到 → 项目规则 .cursor/rules/"
    write_cursor_rule "$PROJECT/.cursor/rules/sd-agent-team.mdc" "$SRC"
  else
    echo "[cursor] Cursor 检测到，但其用户级规则在设置界面配置——建议用 --project 安装项目级规则"
  fi
fi

# ---------- 7. 自定义工具注册（tools.local，适配 ZCode / DeepSeek Harness 等未内置工具）----------
# 格式每行: 工具名|类型|目标路径  类型: skills=技能目录 agents=AGENTS.md文件 prompt=提示词目标目录
# 解析要点：CRLF 行尾的 \r 必须剥离；末行没有换行符时也要读到（|| [ -n "$line" ]）
local_file="$SRC/adapters/tools.local"
if [ -f "$local_file" ]; then
  while IFS= read -r raw || [ -n "$raw" ]; do
    line="${raw%$'\r'}"
    # 去掉首尾空白
    line="$(printf '%s' "$line" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
    case "$line" in ''|\#*) continue ;; esac
    name="${line%%|*}"
    rest="${line#*|}"
    type="${rest%%|*}"
    target="${rest#*|}"
    # 目标路径里若含 | 会被上面截断，这里不还原（路径含 | 极罕见，提示用户改用 --agents-to）
    if [ "$name" = "$line" ] || [ "$type" = "$rest" ]; then
      echo "  [warn] tools.local 格式错误（应为 工具名|类型|路径），已跳过: $line"
      continue
    fi
    # 剥离各字段尾部空白
    name="$(printf '%s' "$name" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
    type="$(printf '%s' "$type" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
    target="$(printf '%s' "$target" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
    [ -z "$target" ] && { echo "  [warn] tools.local 缺少目标路径，已跳过: $line"; continue; }
    if want "$name"; then
      case "$type" in
        skills) echo "[$name] 注册(skills目录) → $target"; install_skills_dir "$target" ;;
        agents) echo "[$name] 注册(AGENTS.md) → $target"; append_block "$target" "$SRC" ;;
        prompt) echo "[$name] 注册(system prompt) → $target"
                act "mkdir -p '$target'"
                act "cp '$SRC/adapters/COMBINED-PROMPT.md' '$target/'" ;;
        *) echo "  [warn] [$name] 未知类型 '$type'，跳过（应为 skills/agents/prompt）" ;;
      esac
      detected="$detected $name"
    fi
  done < "$local_file"
fi

# ---------- 8. 命令行直指定（一次性安装，无需注册文件）----------
if [ -n "$CUSTOM_SKILLS" ]; then
  echo "[custom] --skills-to → $CUSTOM_SKILLS"; install_skills_dir "$CUSTOM_SKILLS"; detected="$detected custom"
fi
if [ -n "$CUSTOM_AGENTS" ]; then
  echo "[custom] --agents-to → $CUSTOM_AGENTS"; append_block "$CUSTOM_AGENTS" "$SRC"; detected="$detected custom"
fi
if [ -n "$CUSTOM_PROMPT" ]; then
  echo "[custom] --prompt-to → $CUSTOM_PROMPT"
  act "mkdir -p '$CUSTOM_PROMPT'"
  act "cp '$SRC/adapters/COMBINED-PROMPT.md' '$CUSTOM_PROMPT/'"
  detected="$detected custom"
fi

# ---------- 9. 项目级安装 ----------
if [ -n "$PROJECT" ]; then
  echo "[project] 项目级安装 → $PROJECT"
  if [ "$DRY" = "1" ]; then
    echo "  [dry-run] sync '$SRC' → '$PROJECT/sd-agent-team'"
    echo "  [dry-run] maintain block → '$PROJECT/AGENTS.md'"
  else
    mkdir -p "$PROJECT"
    sync_dir "$SRC" "$PROJECT/sd-agent-team"
    # 项目根 AGENTS.md 一律按标记块维护：已有内容绝不覆盖
    append_block "$PROJECT/AGENTS.md" "$PROJECT/sd-agent-team"
  fi
  if [ -d "$HOME_DIR/.claude" ]; then install_skills_dir "$PROJECT/.claude/skills"; fi
fi

echo "=========================================="
if [ -z "$detected" ] && [ -z "$PROJECT" ]; then
  echo "未检测到已知 Agent 工具。"
  echo "三种接入方式："
  echo "  1) 命令行直指定:  bash install.sh --skills-to <目录> / --agents-to <AGENTS.md路径> / --prompt-to <目录>"
  echo "  2) 注册文件:      复制 adapters/tools.local.example 为 adapters/tools.local，按行登记你的工具"
  echo "  3) Harness/API:   直接用 adapters/COMBINED-PROMPT.md 作为 system prompt"
else
  echo "检测到并处理: ${detected:-（项目级）}"
  [ "$DRY" = "1" ] && echo "以上为预览。去掉 --dry-run 重新运行即正式安装。"
  echo "安装后请重启各工具会话以加载新技能。"
fi
