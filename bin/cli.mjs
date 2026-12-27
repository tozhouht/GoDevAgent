#!/usr/bin/env node
/*
 * godevagent — 安装器 CLI
 *
 * npx godevagent                     探测本机 Agent 工具并安装
 * npx godevagent --dry-run           只预览
 * npx godevagent --only claude,codex 只装指定工具（只过滤内置探测结果）
 * npx godevagent --project ./repo    安装为项目级
 * npx godevagent list                列出探测结果与安装状态
 * npx godevagent prompt [dir]        输出合并版系统提示词（默认打印用法，给 dir 则写入该目录）
 *
 * 设计要点：
 * 1. 技能包先落盘到稳定目录 ~/.godevagent/skills（npx 缓存是临时的，不能长期引用），
 *    再从那里安装到各工具，保证 AGENTS.md 里的引用路径不会失效。
 * 2. 绝不静默覆盖用户内容：已有 AGENTS.md 一律按标记块维护（块外原样保留）；
 *    替换已存在的技能目录前先备份为 <目录>.bak。
 * 3. dry-run 预览使用包内源目录，与真实安装来源一致。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { readText, listRoles, buildCombined } from './lib/combined.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '..');
const PKG_SRC = path.join(PKG_ROOT, 'sd-agent-team');
const HOME = os.homedir();
const STABLE_DIR = process.env.GODEVA_HOME
  ? path.resolve(process.env.GODEVA_HOME)
  : path.join(HOME, '.godevagent');
const STABLE_SKILLS = path.join(STABLE_DIR, 'skills');

const MARK_BEGIN = '<!-- SD-AGENT-TEAM:BEGIN (auto-generated, do not edit inside) -->';
const MARK_END = '<!-- SD-AGENT-TEAM:END -->';
const CURSOR_FRONTMATTER = [
  '---',
  'description: SD Agent Team 研发流水线（自动生成，勿手改；改 Skill 后重跑安装器）',
  'globs:',
  'alwaysApply: true',
  '---',
  '',
].join('\n');

/* ---------------- 参数解析 ---------------- */
const argv = process.argv.slice(2);
const opt = {
  cmd: 'install', dryRun: false, only: [], project: '',
  skillsTo: '', agentsTo: '', promptTo: '', promptArg: '',
};
const valueFlags = {
  '--only': 'only', '--project': 'project',
  '--skills-to': 'skillsTo', '--agents-to': 'agentsTo', '--prompt-to': 'promptTo',
};
const positionals = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--dry-run' || a === '-n') opt.dryRun = true;
  else if (a === '--help' || a === '-h') opt.cmd = 'help';
  else if (a === '--version' || a === '-v') opt.cmd = 'version';
  else if (valueFlags[a]) {
    const v = argv[++i];
    if (v === undefined) die(`缺少参数值: ${a}`);
    if (a === '--only') opt.only = v.split(',').map((s) => s.trim()).filter(Boolean);
    else opt[valueFlags[a]] = v;
  } else if (a === 'install' || a === 'list' || a === 'prompt' || a === 'help') opt.cmd = a;
  else if (a.startsWith('-')) die(`未知参数: ${a}（用 --help 查看用法）`);
  else positionals.push(a);
}
if (positionals.length) {
  // 位置参数只对 prompt 子命令有意义；其余一律报错，避免打错一个字就建目录、改文件
  if (opt.cmd !== 'prompt') {
    die(`未知参数: ${positionals[0]}\n  项目级安装请用 --project <目录>；生成提示词请用 prompt <目录>；用 --help 查看全部用法`);
  }
  if (positionals.length > 1) die(`prompt 只接受一个目录参数，收到 ${positionals.length} 个`);
  opt.promptArg = positionals[0];
}

/* ---------------- 工具函数 ---------------- */
function die(msg) { console.error(`\x1b[31m错误\x1b[0m ${msg}`); process.exit(1); }
function ok(msg) { console.log(`\x1b[32m✓\x1b[0m ${msg}`); }
function info(msg) { console.log(`\x1b[36m·\x1b[0m ${msg}`); }
function warn(msg) { console.log(`\x1b[33m!\x1b[0m ${msg}`); }
function step(msg) { console.log(opt.dryRun ? `  \x1b[90m[dry-run]\x1b[0m ${msg}` : `  \x1b[90m[install]\x1b[0m ${msg}`); }
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** 统一文本读取：剥离 BOM + 归一化换行（Windows 克隆 / 编辑器会带来 CRLF 与 BOM） */
function readTextLocal(file) {
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/**
 * 解析用户给的目标路径。
 * Git Bash 风格路径（/c/Users/x）在 bash 脚本里能用，但 Node 在 Windows 上会解析成 C:\c\Users\x，
 * 这里统一转换，避免「路径写对却装错地方」。
 */
function resolveTarget(p) {
  if (process.platform === 'win32') {
    const msys = /^\/([a-zA-Z])\/(.*)$/.exec(p);
    if (msys) return path.resolve(`${msys[1].toUpperCase()}:/${msys[2]}`);
  }
  return path.resolve(p);
}

function onPath(cmd) {
  const exts = process.platform === 'win32' ? ['.cmd', '.exe', '.bat', ''] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) if (exists(path.join(dir, cmd + ext))) return true;
  }
  return false;
}

/** 递归列出目录下所有文件的相对路径（排序） */
function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, base, out);
    else out.push(path.relative(base, p));
  }
  return out.sort();
}

/** 两棵目录树内容是否完全一致（用于「已是最新」判定，避免无谓覆盖） */
function sameTree(a, b) {
  try {
    const fa = listFiles(a), fb = listFiles(b);
    if (fa.length !== fb.length) return false;
    for (let i = 0; i < fa.length; i++) {
      if (fa[i] !== fb[i]) return false;
      if (!fs.readFileSync(path.join(a, fa[i])).equals(fs.readFileSync(path.join(b, fb[i])))) return false;
    }
    return true;
  } catch { return false; }
}

/** 把已存在的 target 挪到 <target>.bak（覆盖更早的备份），返回备份路径；不存在则返回 null */
function backupExisting(target) {
  if (!exists(target)) return null;
  const bak = target + '.bak';
  fs.rmSync(bak, { recursive: true, force: true });
  fs.renameSync(target, bak);
  return bak;
}

/** 同步一个目录：一致跳过，不一致先备份再覆盖，绝不静默删除用户改动 */
function syncDir(src, target) {
  if (opt.dryRun) { step(`sync ${src} → ${target}`); return; }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (isDir(target) && sameTree(src, target)) {
    info(`${path.basename(target)} 已是最新，跳过`);
    return;
  }
  const bak = backupExisting(target);
  if (bak) warn(`${path.basename(target)} 原有内容已备份到 ${bak}`);
  fs.cpSync(src, target, { recursive: true });
  step(`installed ${target}`);
}

function readVersion() {
  try {
    const v = JSON.parse(readText(path.join(PKG_ROOT, 'package.json'))).version;
    return typeof v === 'string' && v ? v : null;
  } catch { return null; }
}

function ensureStable() {
  // 预览必须反映真实安装来源，统一用包内目录（稳定目录可能过期）
  if (opt.dryRun) return PKG_SRC;
  if (!isDir(PKG_SRC)) die(`技能包源目录不存在: ${PKG_SRC}`);

  const verFile = path.join(STABLE_DIR, 'VERSION');
  const cur = exists(verFile) ? readText(verFile).trim() : '';
  const ver = readVersion();

  if (isDir(STABLE_SKILLS) && ver && cur === ver) return STABLE_SKILLS;
  if (!ver && isDir(STABLE_SKILLS)) {
    warn('无法读取包版本号，保留现有稳定目录（不清空、不覆盖）');
    return STABLE_SKILLS;
  }

  fs.mkdirSync(STABLE_DIR, { recursive: true });
  const tmp = `${STABLE_SKILLS}.new-${process.pid}`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.cpSync(PKG_SRC, tmp, { recursive: true });   // 先完整落盘到临时目录，成功后再替换
  if (isDir(STABLE_SKILLS)) {
    const bak = backupExisting(STABLE_SKILLS);
    info(`稳定目录版本 ${cur || '未知'} → ${ver || '未知'}，旧版本已备份到 ${bak}`);
  }
  fs.renameSync(tmp, STABLE_SKILLS);
  fs.writeFileSync(verFile, (ver || 'unknown') + '\n');
  info(`技能包已落盘到稳定目录: ${STABLE_SKILLS}`);
  return STABLE_SKILLS;
}

function installSkills(dest) {
  const src = ensureStable();
  const roles = listRoles(src);
  if (!roles.length) die(`源目录没有任何角色目录: ${src}`);
  if (!opt.dryRun) fs.mkdirSync(dest, { recursive: true });
  for (const a of roles) syncDir(path.join(src, a), path.join(dest, a));
}

function readAgentsMd() {
  return readText(path.join(PKG_SRC, 'adapters', 'AGENTS.md')).trim();
}

function buildBlock(refRoot) {
  return [
    MARK_BEGIN, '',
    readAgentsMd(),
    '', `**Skill 包位置：** \`${refRoot}\``, '', MARK_END,
  ].join('\n');
}

/** 按标记块维护 AGENTS.md：块外内容原样保留，绝不整文件覆盖 */
function appendAgentsBlock(file, refRoot) {
  const block = buildBlock(refRoot);
  const existing = exists(file) ? readText(file) : '';
  const b = existing.indexOf(MARK_BEGIN);
  const e = existing.indexOf(MARK_END);
  if (b !== -1 && e > b) {
    const current = existing.slice(b, e + MARK_END.length);
    if (current === block) { info(`${file} 安装块已是最新，跳过`); return; }
    if (opt.dryRun) { step(`update block → ${file}`); return; }
    fs.writeFileSync(file, existing.slice(0, b) + block + existing.slice(e + MARK_END.length));
    ok(`${file} 安装块已更新为最新（块外内容未改动）`);
    return;
  }
  if (b !== -1) {
    warn(`${file} 含 BEGIN 但缺 END 标记，未改动，请手动检查`);
    return;
  }
  if (opt.dryRun) { step(`append block → ${file}`); return; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, (existing ? '\n' : '') + block + '\n');
  step(`appended block → ${file}`);
}

/** Cursor 规则必须带 frontmatter 才会被加载；已有非本工具生成的文件先备份 */
function writeCursorRule(file, refRoot) {
  const block = buildBlock(refRoot);
  const existing = exists(file) ? readText(file) : '';
  const b = existing.indexOf(MARK_BEGIN);
  const e = existing.indexOf(MARK_END);

  if (b !== -1 && e > b) {
    const head = existing.slice(0, b);
    const updated = head + block + existing.slice(e + MARK_END.length);
    if (updated === existing) { info(`${file} 已是最新，跳过`); return; }
    if (opt.dryRun) { step(`update cursor rule → ${file}`); return; }
    fs.writeFileSync(file, updated);
    ok(`${file} 已更新为最新`);
    return;
  }
  if (b !== -1) {
    warn(`${file} 含 BEGIN 但缺 END 标记，未改动，请手动检查`);
    return;
  }
  if (opt.dryRun) { step(`write cursor rule → ${file}`); return; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (existing) {
    const bak = backupExisting(file);
    warn(`${file} 原有内容已备份到 ${bak}`);
  }
  fs.writeFileSync(file, CURSOR_FRONTMATTER + block + '\n');
  step(`wrote ${file}`);
}

/** 合并提示词生成算法见 bin/lib/combined.mjs（与 build-combined.sh、validate 共用） */

/* ---------------- 工具探测 ---------------- */
const tools = [
  { id: 'claude', label: 'Claude Code', kind: 'skills', dest: path.join(HOME, '.claude', 'skills'), detect: () => isDir(path.join(HOME, '.claude')) || onPath('claude') },
  { id: 'workbuddy', label: 'WorkBuddy', kind: 'skills', dest: path.join(HOME, '.workbuddy', 'skills'), detect: () => isDir(path.join(HOME, '.workbuddy', 'skills')) || onPath('workbuddy') },
  { id: 'codex', label: 'Codex', kind: 'agents', dest: path.join(HOME, '.codex', 'AGENTS.md'), detect: () => isDir(path.join(HOME, '.codex')) || onPath('codex') },
  { id: 'opencode', label: 'OpenCode', kind: 'agents', dest: path.join(HOME, '.config', 'opencode', 'AGENTS.md'), detect: () => isDir(path.join(HOME, '.config', 'opencode')) || onPath('opencode') },
  { id: 'gemini', label: 'Gemini CLI', kind: 'agents', dest: path.join(HOME, '.gemini', 'GEMINI.md'), detect: () => isDir(path.join(HOME, '.gemini')) || onPath('gemini') },
  { id: 'cursor', label: 'Cursor', kind: 'cursor', dest: '', detect: () => isDir(path.join(HOME, '.cursor')) || onPath('cursor') },
];

/** --only 只过滤内置探测结果与 tools.local 注册项；显式目标参数（--skills-to 等）始终执行 */
const wanted = (id) => opt.only.length === 0 || opt.only.includes(id);

/** 读取 tools.local 注册表（ZCode / DeepSeek Harness 等未内置工具） */
function readToolsLocal() {
  const f = path.join(PKG_SRC, 'adapters', 'tools.local');
  if (!exists(f)) return [];
  const out = [];
  for (const raw of readText(f).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('|').map((s) => s.trim());
    if (parts.length < 3 || !parts[0] || !parts[1] || !parts.slice(2).join('|').trim()) {
      warn(`tools.local 格式错误（应为 工具名|类型|路径），已跳过: ${line}`);
      continue;
    }
    const [name, type, ...rest] = parts;
    const target = rest.join('|').trim();
    if (!['skills', 'agents', 'prompt'].includes(type)) {
      warn(`tools.local: ${name} 类型未知「${type}」（应为 skills/agents/prompt），已跳过`);
      continue;
    }
    out.push({ name, type, target });
  }
  return out;
}

/* ---------------- 命令实现 ---------------- */
function cmdList() {
  console.log('\n检测本机 Agent 工具:\n');
  for (const t of tools) {
    const hit = t.detect();
    const installed = t.kind === 'skills'
      ? isDir(path.join(t.dest, '00-orchestrator'))
      : (t.dest && exists(t.dest) && readText(t.dest).includes('SD-AGENT-TEAM:BEGIN'));
    console.log(`  ${hit ? '\x1b[32m●\x1b[0m' : '\x1b[90m○\x1b[0m'} ${t.label.padEnd(14)} ${hit ? (installed ? '已安装' : '可安装') : '未检测到'}`);
  }
  const local = readToolsLocal();
  if (local.length) {
    console.log('\ntools.local 注册的工具:\n');
    for (const e of local) console.log(`  \x1b[36m●\x1b[0m ${e.name.padEnd(14)} ${e.type} → ${e.target}`);
  }
  const ver = readVersion();
  console.log(`\n稳定目录: ${STABLE_SKILLS} ${isDir(STABLE_SKILLS) ? '(已存在)' : '(尚未创建)'}`);
  console.log(`版本: ${ver || '未知'}`);
  console.log(`角色数: ${listRoles(PKG_SRC).length}\n`);
}

function cmdInstall() {
  const ver = readVersion();
  console.log(`\nGoDevAgent v${ver || '?'} 安装器${opt.dryRun ? ' (dry-run 预览)' : ''}\n`);
  if (opt.dryRun) info(`预览源: ${PKG_SRC}`);
  let n = 0;
  const src = ensureStable();

  for (const t of tools) {
    if (!wanted(t.id) || !t.detect()) continue;
    if (t.kind === 'cursor' && !opt.project) {
      info('Cursor 检测到：其用户级规则在设置界面配置，建议用 --project 安装项目级');
      continue;
    }
    console.log(`\n[${t.id}] ${t.label}`);
    if (t.kind === 'skills') installSkills(t.dest);
    else if (t.kind === 'agents') appendAgentsBlock(t.dest, src);
    else if (t.kind === 'cursor' && opt.project) {
      writeCursorRule(path.join(opt.project, '.cursor', 'rules', 'sd-agent-team.mdc'), src);
    }
    n++;
  }

  for (const e of readToolsLocal()) {
    if (!wanted(e.name)) continue;
    console.log(`\n[${e.name}] 注册(${e.type}) → ${e.target}`);
    const target = resolveTarget(e.target);
    if (e.type === 'skills') installSkills(target);
    else if (e.type === 'agents') appendAgentsBlock(target, src);
    else {
      const out = path.join(target, 'COMBINED-PROMPT.md');
      if (opt.dryRun) step(`write combined prompt → ${out}`);
      else { fs.mkdirSync(target, { recursive: true }); fs.writeFileSync(out, buildCombined(PKG_SRC)); step(`wrote ${out}`); }
    }
    n++;
  }

  if (opt.skillsTo) { console.log(`\n[custom] ${opt.skillsTo}`); installSkills(resolveTarget(opt.skillsTo)); n++; }
  if (opt.agentsTo) { console.log(`\n[custom] ${opt.agentsTo}`); appendAgentsBlock(resolveTarget(opt.agentsTo), src); n++; }
  if (opt.promptTo) {
    console.log(`\n[custom] ${opt.promptTo}`);
    const out = path.join(resolveTarget(opt.promptTo), 'COMBINED-PROMPT.md');
    if (opt.dryRun) step(`write combined prompt → ${out}`);
    else { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, buildCombined(PKG_SRC)); step(`wrote ${out}`); }
    n++;
  }

  if (opt.project) {
    console.log(`\n[project] ${opt.project}`);
    const projectDir = resolveTarget(opt.project);
    const dest = path.join(projectDir, 'sd-agent-team');
    if (opt.dryRun) {
      step(`sync pack → ${dest}`);
      step(`maintain block → ${path.join(projectDir, 'AGENTS.md')}`);
    } else {
      fs.mkdirSync(projectDir, { recursive: true });
      syncDir(PKG_SRC, dest);
      // 项目根 AGENTS.md 一律按标记块维护：已有内容绝不覆盖
      appendAgentsBlock(path.join(projectDir, 'AGENTS.md'), dest);
      step(`project-level install → ${projectDir}`);
    }
    n++;
  }

  console.log('');
  if (n === 0) {
    console.log('未检测到可安装的工具。可手动指定：');
    console.log('  npx godevagent --skills-to <目录>   # 有 skills 目录约定的工具');
    console.log('  npx godevagent --agents-to <文件>   # 读 AGENTS.md 的工具');
    console.log('  npx godevagent --prompt-to <目录>   # 纯 Harness / API');
  } else {
    ok(`完成：处理 ${n} 个目标${opt.dryRun ? '（预览模式，未写入）' : ''}。重启各工具会话以加载技能。`);
  }
  console.log('');
}

function cmdPrompt() {
  // 合并提示词永远从包内源目录生成（权威来源），不依赖稳定目录，也不产生落盘副作用
  const src = PKG_SRC;
  const dir = opt.promptArg;
  if (!dir) {
    console.log(`合并提示词内容可由以下方式获取：\n  npx godevagent prompt ./out      # 写入 ./out/COMBINED-PROMPT.md\n源码: ${src}`);
    return;
  }
  const out = path.join(resolveTarget(dir), 'COMBINED-PROMPT.md');
  if (opt.dryRun) { step(`write combined prompt → ${out}`); return; }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buildCombined(src));
  ok(`已生成 ${out}`);
}

function cmdHelp() {
  console.log(`
GoDevAgent v${readVersion() || '?'} — 研发全流程 Agent 团队安装器

用法:
  npx godevagent                       探测并安装到所有检测到的 Agent 工具
  npx godevagent --dry-run             只预览，不写入
  npx godevagent --only claude,codex   只装指定工具（只过滤内置探测与 tools.local 注册项）
  npx godevagent --project ./repo      安装为项目级（写入项目目录）
  npx godevagent list                  列出探测结果与安装状态
  npx godevagent prompt ./out          生成合并版系统提示词（纯 API/Harness 用）

自定义目标（显式指定，始终执行，不受 --only 影响）:
  --skills-to <目录>   工具使用 skills 目录约定
  --agents-to <文件>   工具读取 AGENTS.md / GEMINI.md
  --prompt-to <目录>   只能吃 system prompt 的 Harness

环境变量:
  GODEVA_HOME          覆盖稳定目录（默认 ~/.godevagent）

安全性:
  已有的 AGENTS.md / GEMINI.md 一律按标记块维护，块外内容原样保留；
  替换已存在的技能目录前，旧内容备份为 <目录>.bak。
`);
}

/* ---------------- 入口 ---------------- */
if (opt.cmd === 'help') cmdHelp();
else if (opt.cmd === 'version') console.log(readVersion() || 'unknown');
else if (opt.cmd === 'list') cmdList();
else if (opt.cmd === 'prompt') cmdPrompt();
else cmdInstall();
