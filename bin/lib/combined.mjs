/*
 * 合并提示词生成（单一事实来源）
 *
 * bin/cli.mjs 的 prompt 子命令、adapters/build-combined.sh、scripts/validate-skills.mjs
 * 全部复用本模块，保证「生成的合并提示词」只有一种算法——避免出现
 * 「改了 SKILL.md 忘了重跑生成脚本」或「两处算法不一致」的漂移。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 统一文本读取：剥离 BOM + 归一化换行（Windows 克隆 / 编辑器会带来 CRLF 与 BOM） */
export function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

export const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** 角色目录清单以实际目录为准（不硬编码，避免清单与结构漂移） */
export function listRoles(src) {
  if (!isDir(src)) return [];
  return fs.readdirSync(src, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d{2}-[a-z-]+$/.test(d.name))
    .map((d) => d.name)
    .sort();
}

const HEAD = [
  '# SD Agent Team — 单文件合并提示词（自动生成）',
  '',
  '你是研发流水线的多角色 Agent。每个用户请求先判断属于哪个阶段/角色，',
  '然后严格按对应角色的定义执行；无明确归属时按 00-orchestrator 的规则调度。',
  '所有阶段产物按各角色定义写入项目 docs/ 目录，判定以文件为准。',
  '',
  '',
].join('\n');

const SEPARATOR = '='.repeat(62);

/**
 * 合并 src（技能包根目录，含 0X-xxx/SKILL.md）下全部角色为单文件提示词。
 * 输出与历史 build-combined.sh 的格式保持一致：角色之间空行 + 62 个等号分隔线。
 */
export function buildCombined(src) {
  const roles = listRoles(src);
  if (!roles.length) throw new Error(`源目录没有任何角色目录: ${src}`);
  const body = roles.map((a) => {
    const text = readText(path.join(src, a, 'SKILL.md')).replace(/\n+$/, '');
    return `\n${SEPARATOR}\n\n${text}\n`;
  }).join('');
  return HEAD + body;
}
