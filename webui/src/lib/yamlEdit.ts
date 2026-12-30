import yaml from 'js-yaml';

/** 去掉 YAML 标量两端的引号（保留内部内容） */
export function unquoteScalar(v: string): string {
  const s = v.trim();
  if (s.length >= 2 && ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"')))) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

export function yamlSingleQuote(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

/** 匹配键名（支持普通标识、中文或单双引号包裹、含冒号的键名） */
function keyRegexFor(key: string): RegExp {
  const q1 = `'${key.replace(/'/g, "''")}'`;
  const q2 = `"${key.replace(/"/g, '\\"')}"`;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^(?:${esc(key)}|${esc(q1)}|${esc(q2)}):(?:\\s|$)`);
}

export function isValidHttpUrl(u: string): boolean {
  try {
    const url = new URL(u.trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') && !!url.hostname;
  } catch {
    return false;
  }
}

/**
 * 找到 proxy-providers 块的范围 [startLine, endLineExclusive) 与一级子键缩进
 */
function findProviderRoot(lines: string[]): { start: number; end: number; childIndent: string } | null {
  for (let i = 0; i < lines.length; i++) {
    if (/^proxy-providers\s*:/.test(lines[i])) {
      let end = lines.length;
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j];
        if (!l.trim() || l.trim().startsWith('#')) continue;
        if (!l.startsWith(' ') && !l.startsWith('\t')) {
          end = j;
          break;
        }
      }
      let childIndent = '';
      for (let j = i + 1; j < end; j++) {
        const l = lines[j];
        if (!l.trim() || l.trim().startsWith('#')) continue;
        const m = l.match(/^(\s+)/);
        if (m) {
          childIndent = m[1];
          break;
        }
      }
      if (!childIndent) childIndent = '  ';
      return { start: i, end, childIndent };
    }
  }
  return null;
}

/**
 * 定位某个订阅块的行区间 [start, end) 及块内属性的标准缩进 propIndent。
 * 严格按缩进层级识别：health-check 下的 url（更深缩进）与顶层 url（同级缩进）绝不会混淆。
 */
export function findProviderBlock(
  text: string,
  name: string,
): { start: number; end: number; childIndent: string; propIndent: string } | null {
  const lines = text.split('\n');
  const root = findProviderRoot(lines);
  if (!root) return null;
  const kre = keyRegexFor(name);
  for (let i = root.start + 1; i < root.end; i++) {
    const l = lines[i];
    if (!l.startsWith(root.childIndent)) continue;
    const rest = l.slice(root.childIndent.length);
    if (rest.startsWith(' ') || rest.startsWith('-')) continue;
    if (!kre.test(rest)) continue;
    // 块结束：下一个缩进等于 childIndent 的非空非注释行，或根块结束
    let end = root.end;
    for (let j = i + 1; j < root.end; j++) {
      const lj = lines[j];
      if (!lj.trim() || lj.trim().startsWith('#')) continue;
      if (lj.startsWith(root.childIndent)) {
        const r2 = lj.slice(root.childIndent.length);
        if (!r2.startsWith(' ') && !r2.startsWith('-')) {
          end = j;
          break;
        }
      }
    }
    // 属性缩进：优先用块内第一个非注释、非空且不以 "<<" 开头的键缩进，否则 childIndent + 2 空格
    let propIndent = `${root.childIndent}  `;
    for (let j = i + 1; j < end; j++) {
      const lj = lines[j];
      if (!lj.trim() || lj.trim().startsWith('#')) continue;
      const m = lj.match(/^(\s+)\S/);
      if (m && m[1].length > root.childIndent.length) {
        propIndent = m[1];
        break;
      }
    }
    return { start: i, end, childIndent: root.childIndent, propIndent };
  }
  return null;
}

export function listProviders(text: string): Array<{ name: string; url: string }> {
  const lines = text.split('\n');
  const root = findProviderRoot(lines);
  if (!root) return [];
  const out: Array<{ name: string; url: string }> = [];
  let cur: { name: string; url: string } | null = null;
  let curPropIndent = '';
  for (let i = root.start + 1; i < root.end; i++) {
    const l = lines[i];
    if (!l.trim() || l.trim().startsWith('#')) continue;
    if (!l.startsWith(root.childIndent)) continue;
    const rest = l.slice(root.childIndent.length);
    if (!rest.startsWith(' ') && !rest.startsWith('-')) {
      const km = rest.match(/^([^:#]+|"[^"]+"|'[^']+')\s*:\s*$/);
      if (km) {
        const pname = unquoteScalar(km[1]);
        cur = { name: pname, url: '' };
        const blk = findProviderBlock(text, pname);
        curPropIndent = blk?.propIndent || `${root.childIndent}  `;
        out.push(cur);
      } else {
        cur = null;
      }
      continue;
    }
    // 严格只认顶层属性缩进 curPropIndent 下的 url:，排除 health-check 下更深缩进的测速 url
    if (cur && curPropIndent && l.startsWith(curPropIndent)) {
      const field = l.slice(curPropIndent.length);
      if (!field.startsWith(' ')) {
        const um = field.match(/^url\s*:\s*(.+?)\s*(?:#.*)?$/);
        if (um) cur.url = unquoteScalar(um[1]);
      }
    }
  }
  return out.filter((p) => p.name);
}

export function setProviderUrl(text: string, name: string, newUrl: string): string {
  if (!isValidHttpUrl(newUrl)) throw new Error('订阅地址必须是有效的 http(s):// 链接（不支持 ss:// 等节点链接）');
  const lines = text.split('\n');
  const blk = findProviderBlock(text, name);
  if (!blk) throw new Error(`未找到订阅「${name}」`);
  const urlRe = /^(\s*url\s*:\s*).*/;
  for (let i = blk.start + 1; i < blk.end; i++) {
    const m = lines[i].match(/^(\s+)url\s*:/);
    if (m && m[1] === blk.propIndent && urlRe.test(lines[i])) {
      lines[i] = `${lines[i].match(/^(\s*url\s*:\s*)/)?.[1] || `${blk.propIndent}url: `}${yamlSingleQuote(newUrl.trim())}`;
      const result = lines.join('\n');
      yaml.load(result); // 语法校验，若失败抛异常由上层兜底
      return result;
    }
  }
  // 块内原本没有 url 键则插到块首键之后（在 propIndent 层）
  const insertLine = `${blk.propIndent}url: ${yamlSingleQuote(newUrl.trim())}`;
  lines.splice(blk.start + 1, 0, insertLine);
  const result = lines.join('\n');
  yaml.load(result);
  return result;
}

export function addProvider(text: string, name: string, url: string, prefixTag?: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('名称不能为空');
  if (/[:#\n\r]/.test(trimmed)) throw new Error('名称不能包含冒号、# 或换行');
  if (listProviders(text).some((p) => p.name === trimmed)) throw new Error(`订阅「${trimmed}」已存在`);
  if (!isValidHttpUrl(url)) throw new Error('订阅地址必须是有效的 http(s):// 链接');
  const lines = text.split('\n');
  const root = findProviderRoot(lines);
  const keyName = /[\s:#[\]{}]/.test(trimmed) ? yamlSingleQuote(trimmed) : trimmed;
  const hasBase = /^\s*<<:\s*\*BaseProvider/.test(text);
  const tag = (prefixTag || `新`).slice(0, 4);
  const newLines = hasBase
    ? [
        `${root?.childIndent || '  '}${keyName}:`,
        `${root?.childIndent || '  '}  <<: *BaseProvider`,
        `${root?.childIndent || '  '}  url: ${yamlSingleQuote(url.trim())}`,
        `${root?.childIndent || '  '}  override: {additional-prefix: '[${tag}] '}`,
      ]
    : [
        `${root?.childIndent || '  '}${keyName}:`,
        `${root?.childIndent || '  '}  type: http`,
        `${root?.childIndent || '  '}  interval: 86400`,
        `${root?.childIndent || '  '}  url: ${yamlSingleQuote(url.trim())}`,
        `${root?.childIndent || '  '}  health-check: {enable: true, url: 'https://cp.cloudflare.com/generate_204', interval: 300, timeout: 5000, lazy: true}`,
      ];
  let result: string;
  if (root) {
    lines.splice(root.end, 0, ...newLines);
    result = lines.join('\n');
  } else {
    result = `proxy-providers:\n${newLines.join('\n')}\n` + text;
  }
  yaml.load(result);
  return result;
}

export function deleteProvider(text: string, name: string): string {
  const lines = text.split('\n');
  const blk = findProviderBlock(text, name);
  if (!blk) throw new Error(`未找到订阅「${name}」`);
  lines.splice(blk.start, blk.end - blk.start);
  const result = lines.join('\n');
  yaml.load(result);
  return result;
}

/** 只替换 clash.config 顶层 key="value"（绝不 source 文件），保留其余行注释与顺序 */
export function setClashConfigVar(text: string, key: string, value: string): string {
  const lines = text.split('\n');
  const re = new RegExp(`^${key}=(.*)$`);
  let replaced = false;
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) {
      const m = lines[i].match(/^([a-zA-Z0-9_]+=)(["']?)([^"'\n]*)\2(.*)$/);
      const q = m?.[2] || '"';
      const tail = m?.[4] || '';
      lines[i] = `${key}=${q}${value}${q}${tail}`;
      replaced = true;
      break;
    }
  }
  if (!replaced) {
    // 插到 source clash.env 那一行之前，避免被末尾语句覆盖
    let idx = lines.findIndex((l) => /^\s*(source|\.)\s+.*clash\.env/.test(l));
    if (idx < 0) idx = lines.length;
    lines.splice(idx, 0, `${key}="${value}"`);
  }
  return lines.join('\n');
}

export function getClashConfigVars(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of text.split('\n')) {
    const m = l.match(/^([a-zA-Z_][a-zA-Z0-9_]*)=(.*)$/);
    if (!m) continue;
    out[m[1]] = unquoteScalar(m[2].replace(/\s+#.*$/, ''));
  }
  return out;
}

export function validateConfigYaml(text: string): { ok: boolean; error?: string } {
  try {
    yaml.load(text);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
