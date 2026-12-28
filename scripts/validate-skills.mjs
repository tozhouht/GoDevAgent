#!/usr/bin/env node
/*
 * 技能包完整性校验：SKILL.md frontmatter、目录编号连续性、模板引用、
 * 合并提示词时效性、安装器清单一致性、额度协议一致性
 * 用法：node scripts/validate-skills.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readText, listRoles, buildCombined } from '../bin/lib/combined.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packDir = path.join(root, 'sd-agent-team');
let errors = 0;

const fail = (msg) => { console.error(`\x1b[31m✗\x1b[0m ${msg}`); errors++; };

/* 解析 frontmatter，返回其正文；不是合法 frontmatter 时返回 null */
function parseFrontmatter(text) {
  if (!text.startsWith('---\n')) return null;
  const end = text.indexOf('\n---', 4);
  if (end === -1) return null;
  return text.slice(4, end);
}

/* 1. 角色目录与 SKILL.md */
const dirs = listRoles(packDir);
if (dirs.length === 0) fail('sd-agent-team 下没有角色目录');

for (const d of dirs) {
  const file = path.join(packDir, d, 'SKILL.md');
  if (!fs.existsSync(file)) { fail(`${d}: 缺少 SKILL.md`); continue; }
  const text = readText(file);
  const fm = parseFrontmatter(text);
  if (fm === null) { fail(`${d}: 缺少 frontmatter（文件须以 --- 开头并闭合）`); continue; }
  for (const key of ['name', 'description']) {
    const re = new RegExp(`^${key}:\\s*\\S`, 'm');
    if (!re.test(fm)) fail(`${d}: frontmatter 缺少或为空 ${key}`);
  }
  const name = (fm.match(/^name:\s*(\S+)/m) || [])[1];
  // name 必须与目录名严格对应（sd-<目录名去掉编号>），避免目录改名后 frontmatter 漂移
  const expected = `sd-${d.slice(3)}`;
  if (name && name !== expected) fail(`${d}: frontmatter name 应为 ${expected}（当前 ${name}）`);
  if (text.trim().split('\n').length < 15) fail(`${d}: 内容过短，疑似残缺`);
}

/* 2. 编号连续性 00..NN */
const nums = dirs.map((d) => Number(d.slice(0, 2)));
nums.forEach((n, i) => { if (n !== i) fail(`角色编号不连续：期望 ${String(i).padStart(2, '0')}，实际 ${String(n).padStart(2, '0')}`); });

/* 3. 引用到的模板必须存在 */
const templates = path.join(packDir, 'templates');
for (const d of dirs) {
  const text = readText(path.join(packDir, d, 'SKILL.md'));
  for (const m of text.matchAll(/templates\/([\w.-]+\.md)/g)) {
    if (!fs.existsSync(path.join(templates, m[1]))) fail(`${d}: 引用的模板不存在 templates/${m[1]}`);
  }
}

/* 4. 合并提示词必须存在且与当前 SKILL.md 一致（防「改了 SKILL 忘了重跑生成脚本」） */
const combined = path.join(packDir, 'adapters', 'COMBINED-PROMPT.md');
if (fs.existsSync(combined)) {
  const onDisk = readText(combined);
  if (onDisk.length < 5000) fail('COMBINED-PROMPT.md 内容异常偏小，请重跑 build-combined.sh');
  let expectedCombined;
  try { expectedCombined = buildCombined(packDir); }
  catch (e) { fail(`无法生成期望的合并提示词：${e.message}`); }
  if (expectedCombined && onDisk.trimEnd() !== expectedCombined.trimEnd()) {
    fail('COMBINED-PROMPT.md 与当前 SKILL.md 不一致（已过期），请重跑 bash sd-agent-team/adapters/build-combined.sh');
  }
} else {
  fail('缺少 adapters/COMBINED-PROMPT.md（运行 bash sd-agent-team/adapters/build-combined.sh）');
}

/* 5. 安装器不应硬编码角色清单（清单以实际目录为准，加角色无需改脚本） */
const hardcodeFiles = [
  path.join(root, 'bin', 'cli.mjs'),
  path.join(packDir, 'adapters', 'install.sh'),
  path.join(packDir, 'adapters', 'build-combined.sh'),
];
for (const f of hardcodeFiles) {
  if (!fs.existsSync(f)) { fail(`缺少安装器文件 ${path.relative(root, f)}`); continue; }
  const t = readText(f);
  // 出现「00-orchestrator 01-requirements」这类连续清单即视为硬编码
  if (/00-orchestrator[\s,'"]+01-requirements/.test(t)) {
    fail(`${path.relative(root, f)} 硬编码了角色清单——应从目录读取，避免新增角色后清单漂移`);
  }
}

/* 6. 包配置 */
let pkg;
try { pkg = JSON.parse(readText(path.join(root, 'package.json'))); }
catch (e) { pkg = {}; fail(`package.json 无法解析：${e.message}`); }
if (!pkg.bin || !pkg.bin.godevagent) fail('package.json 缺少 bin.godevagent');
if (!fs.existsSync(path.join(root, pkg.bin?.godevagent || ''))) fail('bin 指向的文件不存在');
if (!pkg.files?.includes('sd-agent-team/')) fail('package.json files 未包含 sd-agent-team/');
if (!pkg.files?.includes('bin/')) fail('package.json files 未包含 bin/（cli.mjs 依赖 bin/lib/combined.mjs）');

/* 7. 协议一致性（防回归）
 * 7a. AGENTS.md 路线（Codex / OpenCode / Gemini / ZCode）只读适配器，不会自动拿到编排器的新协议，
 *     因此适配器必须显式包含额度中断，且任何文件都不得再宣称「终验是唯一停顿点」。
 * 7b. 四类合法停顿点必须在编排器中定义，适配器同步。 */
const staleClaims = [
  /唯一停顿点是终验/,
  /除终验外[，,]任何阶段不得停下/,
  /全流程唯一的停顿点就是终验/,
  /终验是全流程唯一人工确认点/,
  /终验是全流程唯一的人工质量确认点/,
  // 停顿点已扩为四类，任何「只有两个停顿点」的旧表述同样算回归
  /仅有的两个合法停顿点/,
  /只有两个合法停顿点/,
  /两类合法停顿点/,
];
const consistencyFiles = [
  path.join(packDir, 'adapters', 'AGENTS.md'),
  ...dirs.map((d) => path.join(packDir, d, 'SKILL.md')),
  path.join(root, 'README.md'),
  path.join(root, 'README_en.md'),
];
for (const f of consistencyFiles) {
  if (!fs.existsSync(f)) continue;
  const t = readText(f);
  for (const re of staleClaims) {
    if (re.test(t)) fail(`${path.relative(root, f)}: 仍含「终验是唯一停顿点」旧表述，与额度中断协议冲突`);
  }
}

const agentsMd = path.join(packDir, 'adapters', 'AGENTS.md');
if (fs.existsSync(agentsMd)) {
  const t = readText(agentsMd);
  for (const kw of ['额度中断', 'quota_exhausted', '暂停', '继续']) {
    if (!t.includes(kw)) fail(`adapters/AGENTS.md 缺少额度中断协议关键内容「${kw}」，AGENTS.md 路线工具拿不到该协议`);
  }
  for (const kw of ['升级上报', '人工任务']) {
    if (!t.includes(kw)) fail(`adapters/AGENTS.md 缺少停顿点「${kw}」，与编排器的四类合法停顿点不一致`);
  }
} else {
  fail('缺少 adapters/AGENTS.md');
}

/* 7c. 每个研发阶段 Skill 都必须含额度上报红线（防止某阶段遇到额度错误自行重试/空转）
 * 09-shortcut 是快捷入口（只做指令翻译），不是研发阶段，豁免。 */
const SHORTCUT = '09-shortcut';
for (const d of dirs) {
  if (d === '00-orchestrator' || d === '08-notifier' || d === SHORTCUT) continue;
  const t = readText(path.join(packDir, d, 'SKILL.md'));
  if (!/额度不足|额度中断/.test(t)) fail(`${d}: 缺少额度不足上报红线`);
}

/* 7d. 通知事件必须在三处一致：编排器派发、通知官事件表、notify 配置模板 */
const orchestrator = readText(path.join(packDir, '00-orchestrator', 'SKILL.md'));
const notifier = readText(path.join(packDir, '08-notifier', 'SKILL.md'));
const notifyTpl = path.join(templates, 'notify-config-template.md');
const notifyTplText = fs.existsSync(notifyTpl) ? readText(notifyTpl) : '';
const eventNames = [...new Set([...notifier.matchAll(/^\| ([a-z_]+) \|/gm)].map((m) => m[1]))];
if (eventNames.length === 0) fail('08-notifier 事件清单为空或格式变更，无法校验事件一致性');
for (const ev of eventNames) {
  if (!orchestrator.includes(ev)) fail(`事件 ${ev} 在通知官清单中，但编排器从未派发（${ev}）`);
  if (notifyTplText && !new RegExp(`^\\s*${ev}:`, 'm').test(notifyTplText)) {
    fail(`事件 ${ev} 在通知官清单中，但 templates/notify-config-template.md 没有对应开关`);
  }
}

/* 8. 变更模式一致性（存量项目支持，防回归）
 * 8a. 编排器必须定义模式判定与阶段 0；AGENTS.md 路线只读适配器，必须自带同一套协议。
 * 8b. 01–07 每个阶段都必须有变更模式节，否则该阶段会按绿地模式处理已有项目。
 * 8c. 现状盘点模板必须存在且被需求阶段引用。
 * 8d. 任何文件都不得再宣称「只支持新项目」。 */
const baselineTpl = path.join(templates, 'baseline-template.md');
if (!fs.existsSync(baselineTpl)) {
  fail('缺少 templates/baseline-template.md（变更模式阶段 0 现状盘点模板）');
}

for (const kw of ['模式判定', '变更模式', '现状盘点', '阶段 0', '基线测试']) {
  if (!orchestrator.includes(kw)) fail(`00-orchestrator 缺少变更模式关键内容「${kw}」`);
}

const agentsText = fs.existsSync(agentsMd) ? readText(agentsMd) : '';
for (const kw of ['模式判定', '变更模式', '现状盘点', '基线测试', '破坏性变更']) {
  if (!agentsText.includes(kw)) fail(`adapters/AGENTS.md 缺少变更模式关键内容「${kw}」，AGENTS.md 路线工具拿不到该协议`);
}

for (const d of dirs) {
  if (d === '00-orchestrator' || d === '08-notifier' || d === SHORTCUT) continue;
  const t = readText(path.join(packDir, d, 'SKILL.md'));
  if (!t.includes('变更模式')) fail(`${d}: 缺少「变更模式」节，已有项目会被按绿地模式处理`);
}

const reqText = readText(path.join(packDir, '01-requirements', 'SKILL.md'));
if (!reqText.includes('templates/baseline-template.md')) {
  fail('01-requirements 未引用 templates/baseline-template.md，阶段 0 盘点没有产出模板');
}

const greenfieldOnly = [
  /只支持新项目/,
  /仅适用于新项目/,
  /只适用于全新项目/,
  /不支持已有项目/,
  /不支持存量项目/,
];
for (const f of consistencyFiles) {
  if (!fs.existsSync(f)) continue;
  const t = readText(f);
  for (const re of greenfieldOnly) {
    if (re.test(t)) fail(`${path.relative(root, f)}: 仍含「只支持新项目」旧表述，与变更模式冲突`);
  }
}

/* 9. 快捷入口一致性（/godev 前缀短指令，防回归）
 * 9a. 09-shortcut 必须存在且只做指令翻译，不复制角色规则。
 * 9b. 核心短指令与翻译目标齐全；AGENTS.md 路线也须告知 /godev 入口。 */
const shortcutFile = path.join(packDir, SHORTCUT, 'SKILL.md');
if (!fs.existsSync(shortcutFile)) {
  fail(`缺少 ${SHORTCUT}/SKILL.md（/godev 快捷入口）`);
} else {
  const t = readText(shortcutFile);
  for (const kw of ['/godev', '/godev-change', '/godev-resume', '/godev-status', 'sd-orchestrator', '不新增停顿点']) {
    if (!t.includes(kw)) fail(`${SHORTCUT}: 缺少快捷入口关键内容「${kw}」`);
  }
  // 核心短指令对照表必须覆盖各阶段单角色调用
  for (const cmd of ['/godev-req', '/godev-proto', '/godev-arch', '/godev-task', '/godev-code', '/godev-test', '/godev-release']) {
    if (!t.includes(cmd)) fail(`${SHORTCUT}: 短指令对照表缺少「${cmd}」`);
  }
}
if (agentsText && !agentsText.includes('/godev')) {
  fail('adapters/AGENTS.md 缺少 /godev 快捷入口说明，AGENTS.md 路线工具不知道短指令');
}

/* 10. 选型护栏一致性（稳定、成熟、最适合，防回归）
 * 10a. 架构师与适配器必须自带选型护栏的核心约束（AGENTS.md 路线工具读不到时也要守住）。
 * 10b. 架构模板必须含成熟度证据列与门槛说明，确保拍板留痕落地到交接物。
 * 10c. 禁止回退到「社区活跃、团队熟悉、最小复杂度」这类过软、允许尝鲜的旧拍板原则。 */
const archText = readText(path.join(packDir, '03-architecture', 'SKILL.md'));
for (const kw of ['选型护栏', '成熟度硬门槛', '成熟度证据', '场景默认成熟锚点', '禁止', '既有技术栈']) {
  if (!archText.includes(kw)) fail(`03-architecture 缺少选型护栏关键内容「${kw}」`);
}
for (const kw of ['技术选型护栏', '成熟度硬门槛', '成熟度证据', '禁止']) {
  if (!agentsText.includes(kw)) fail(`adapters/AGENTS.md 缺少选型护栏关键内容「${kw}」，AGENTS.md 路线工具可能拍出尝鲜选型`);
}
const archTplText = fs.existsSync(path.join(templates, 'architecture-template.md'))
  ? readText(path.join(templates, 'architecture-template.md')) : '';
for (const kw of ['选型护栏', '成熟度证据', '成熟度硬门槛', '禁止']) {
  if (!archTplText.includes(kw)) fail(`templates/architecture-template.md 缺少选型护栏/成熟度证据「${kw}」，选型拍板无法留痕`);
}
const looseSelection = [/社区活跃、团队熟悉/, /最小复杂度/];
for (const f of consistencyFiles) {
  if (!fs.existsSync(f)) continue;
  const t = readText(f);
  for (const re of looseSelection) {
    if (re.test(t)) fail(`${path.relative(root, f)}: 仍含过软的旧选型原则「${re}」，与「稳定成熟最适合」护栏冲突`);
  }
}

/* 11. 代码落地位置与 git 仓库初始化一致性（防回归）
 * 11a. 编排器、实现工程师、AGENTS.md 路线都必须写明「代码在项目目录原地、禁 worktree、有 git 自动 init」。
 * 11b. 禁止任何文件鼓励用 worktree 做开发隔离。 */
const orchNow = readText(path.join(packDir, '00-orchestrator', 'SKILL.md'));
const devText = readText(path.join(packDir, '05-developer', 'SKILL.md'));
for (const [label, t] of [['00-orchestrator', orchNow], ['05-developer', devText], ['adapters/AGENTS.md', agentsText]]) {
  for (const kw of ['worktree', '项目目录', 'git init', 'git --version']) {
    if (!t.includes(kw)) fail(`${label} 缺少代码落地/git 初始化关键内容「${kw}」`);
  }
}
const worktreeEncourage = [
  /(建议|推荐|应该|应当|可以|采用|使用)\s*(用\s*)?(git\s*)?worktree/,
  /(?<![不])用\s*git worktree add\s*(隔离开发|进行开发|开发)/,
  /git worktree add .*(推荐|应当|必须)/,
];
for (const f of consistencyFiles) {
  if (!fs.existsSync(f)) continue;
  const t = readText(f);
  for (const re of worktreeEncourage) {
    if (re.test(t)) fail(`${path.relative(root, f)}: 含鼓励 worktree 开发的旧表述「${re}」，与「代码必须在项目目录原地」冲突`);
  }
}

console.log('');
if (errors) { console.error(`校验失败：${errors} 个问题`); process.exit(1); }
const stageCount = dirs.length - 1;
console.log(`\x1b[32m✓\x1b[0m 校验通过：${stageCount} 个研发角色 + 1 个快捷入口(/godev)、模板引用、合并提示词时效性、安装器清单、协议一致性、事件对齐、变更模式一致性、快捷入口一致性、选型护栏一致性、代码落地/git 初始化一致性、包配置均正常`);
