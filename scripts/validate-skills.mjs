#!/usr/bin/env node
/*
 * 技能包完整性校验：SKILL.md frontmatter、目录编号连续性、合并提示词、额度协议一致性
 * 用法：node scripts/validate-skills.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packDir = path.join(root, 'sd-agent-team');
let errors = 0;

const fail = (msg) => { console.error(`\x1b[31m✗\x1b[0m ${msg}`); errors++; };

/* 统一文本读取：剥离 BOM + 归一化换行。
 * Windows 克隆（core.autocrlf=true）得到的是 CRLF，若直接按 '\n' 判定 frontmatter
 * 会把 9 个角色全部误报为「缺少 frontmatter」。所有文本判定必须走这里。 */
function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/* 解析 frontmatter，返回其正文；不是合法 frontmatter 时返回 null */
function parseFrontmatter(text) {
  if (!text.startsWith('---\n')) return null;
  const end = text.indexOf('\n---', 4);
  if (end === -1) return null;
  return text.slice(4, end);
}

/* 1. 角色目录与 SKILL.md */
const dirs = fs.readdirSync(packDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^\d{2}-[a-z-]+$/.test(d.name))
  .map((d) => d.name)
  .sort();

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
  if (name && name !== `sd-${d.slice(3)}` && !name.startsWith('sd-')) {
    fail(`${d}: name 应以 sd- 开头（当前 ${name}）`);
  }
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

/* 4. 合并提示词可生成 */
const combined = path.join(packDir, 'adapters', 'COMBINED-PROMPT.md');
if (fs.existsSync(combined)) {
  const t = readText(combined);
  if (t.length < 5000) fail('COMBINED-PROMPT.md 内容异常偏小，请重跑 build-combined.sh');
  for (const d of dirs) {
    const fm = parseFrontmatter(readText(path.join(packDir, d, 'SKILL.md')));
    const fmName = fm ? (fm.match(/^name:\s*(\S+)/m) || [])[1] : undefined;
    if (!fmName) continue;
    if (!t.includes(fmName)) fail(`COMBINED-PROMPT.md 未包含角色 ${fmName}（${d}），请重跑 build-combined.sh`);
  }
} else {
  fail('缺少 adapters/COMBINED-PROMPT.md（运行 bash adapters/build-combined.sh）');
}

/* 5. 包配置 */
let pkg;
try { pkg = JSON.parse(readText(path.join(root, 'package.json'))); }
catch (e) { pkg = {}; fail(`package.json 无法解析：${e.message}`); }
if (!pkg.bin || !pkg.bin.godevagent) fail('package.json 缺少 bin.godevagent');
if (!fs.existsSync(path.join(root, pkg.bin?.godevagent || ''))) fail('bin 指向的文件不存在');
if (!pkg.files?.includes('sd-agent-team/')) fail('package.json files 未包含 sd-agent-team/');

/* 6. 额度中断协议一致性（防回归）
 * AGENTS.md 路线（Codex / OpenCode / Gemini / ZCode）只读适配器，不会自动拿到编排器的新协议，
 * 因此适配器必须显式包含额度中断，且任何文件都不得再宣称「终验是唯一停顿点」。 */
const staleClaims = [
  /唯一停顿点是终验/,
  /除终验外[，,]任何阶段不得停下/,
  /全流程唯一的停顿点就是终验/,
  /终验是全流程唯一人工确认点/,
];
const consistencyFiles = [
  path.join(packDir, 'adapters', 'AGENTS.md'),
  ...dirs.map((d) => path.join(packDir, d, 'SKILL.md')),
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
} else {
  fail('缺少 adapters/AGENTS.md');
}

console.log('');
if (errors) { console.error(`校验失败：${errors} 个问题`); process.exit(1); }
console.log(`\x1b[32m✓\x1b[0m 校验通过：${dirs.length} 个角色、模板引用、合并提示词、额度协议一致性、包配置均正常`);
