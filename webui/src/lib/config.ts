import yaml from 'js-yaml'

export interface Provider {
  name: string
  url: string
}

export interface EditResult {
  ok: boolean
  text?: string
  error?: string
}

export interface ConfigStats {
  rules: number
  groups: number
  providers: number
}

export interface ProviderUsage {
  name: string
  upload?: number
  download?: number
  total?: number
  expire?: number
}

/* ---------- 基础文本工具 ---------- */

function indentOf(line: string): number {
  const m = /^( *)/.exec(line)
  return m ? m[1].length : 0
}

function isBlankOrComment(line: string): boolean {
  const t = line.trim()
  return t === '' || t.startsWith('#')
}

function unquote(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, '')
}

/** 引用一个 YAML 标量：普通名字原样输出，带特殊字符的加单引号 */
function scalar(value: string): string {
  const safe = /^[A-Za-z0-9_][A-Za-z0-9_.\-/]*$/.test(value) && !/^(true|false|null|yes|no)$/i.test(value)
  if (safe) return value
  return `'${value.replace(/'/g, "''")}'`
}

/**
 * 找到某个顶级段落的行区间（[header 行, 段末行)）。
 * 段末 = 第一行顶格（缩进 0）且非空非注释的行。
 */
export function findSection(lines: string[], key: string): [number, number] | null {
  const start = lines.findIndex((l) => indentOf(l) === 0 && unquote(l.trim()) === `${key}:`)
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (isBlankOrComment(lines[i])) continue
    if (indentOf(lines[i]) === 0) {
      end = i
      break
    }
  }
  return [start, end]
}

/** 段内一级子键的缩进（用于判断订阅块边界） */
function childIndentOf(lines: string[], start: number, end: number): number {
  for (let i = start + 1; i < end; i++) {
    if (isBlankOrComment(lines[i])) continue
    return indentOf(lines[i])
  }
  return -1
}

/**
 * 定位某个订阅块的行区间（[key 行, 块末行)）。
 * 不再写死 2 空格缩进：以段内实际子键缩进为准，缩进改成 4 空格也照样能找到。
 */
export function findProviderBlock(text: string, name: string): [number, number] | null {
  const lines = text.split('\n')
  const sec = findSection(lines, 'proxy-providers')
  if (!sec) return null
  const [s, e] = sec
  const childIndent = childIndentOf(lines, s, e)
  if (childIndent <= 0) return null
  for (let i = s + 1; i < e; i++) {
    const line = lines[i]
    if (isBlankOrComment(line) || indentOf(line) !== childIndent) continue
    const m = /^([^:#]+):/.exec(line.trim())
    if (!m) continue
    if (unquote(m[1]) !== name) continue
    let blockEnd = e
    for (let j = i + 1; j < e; j++) {
      if (isBlankOrComment(lines[j])) continue
      if (indentOf(lines[j]) <= childIndent) {
        blockEnd = j
        break
      }
    }
    return [i, blockEnd]
  }
  return null
}

/** 取段里的第一个订阅块，作为新增订阅的模板 */
function firstProviderBlock(lines: string[], s: number, e: number, childIndent: number): [number, number] | null {
  if (childIndent <= 0) return null
  for (let i = s + 1; i < e; i++) {
    const line = lines[i]
    if (isBlankOrComment(line) || indentOf(line) !== childIndent) continue
    if (!/^[^:#]+:/.test(line.trim())) continue
    let blockEnd = e
    for (let j = i + 1; j < e; j++) {
      if (isBlankOrComment(lines[j])) continue
      if (indentOf(lines[j]) <= childIndent) {
        blockEnd = j
        break
      }
    }
    return [i, blockEnd]
  }
  return null
}

/* ---------- 读取 ---------- */

export function parseProviders(text: string): Provider[] {
  if (!text) return []
  try {
    const doc = yaml.load(text) as { 'proxy-providers'?: Record<string, { url?: string }> } | null
    const map = doc?.['proxy-providers']
    if (map && typeof map === 'object') {
      return Object.keys(map).map((name) => ({ name, url: String(map[name]?.url ?? '') }))
    }
  } catch {
    /* YAML 缺锚点时解析会失败，退回文本扫描 */
  }
  const lines = text.split('\n')
  const sec = findSection(lines, 'proxy-providers')
  if (!sec) return []
  const [s, e] = sec
  const childIndent = childIndentOf(lines, s, e)
  if (childIndent <= 0) return []
  const list: Provider[] = []
  let current: string | null = null
  for (let i = s + 1; i < e; i++) {
    const line = lines[i]
    if (isBlankOrComment(line)) continue
    const ind = indentOf(line)
    if (ind === childIndent) {
      const m = /^([^:#]+):/.exec(line.trim())
      current = m ? unquote(m[1]) : null
      continue
    }
    if (current && /^\s*url:\s*/.test(line)) {
      list.push({ name: current, url: unquote(line.replace(/^\s*url:\s*/, '')) })
      current = null
    }
  }
  return list
}

export function configStats(text: string): ConfigStats | null {
  if (!text) return null
  try {
    const doc = yaml.load(text) as {
      rules?: unknown[]
      'proxy-groups'?: unknown[]
      'proxy-providers'?: Record<string, unknown>
    } | null
    if (!doc) return null
    return {
      rules: Array.isArray(doc.rules) ? doc.rules.length : 0,
      groups: Array.isArray(doc['proxy-groups']) ? doc['proxy-groups'].length : 0,
      providers: doc['proxy-providers'] ? Object.keys(doc['proxy-providers']).length : 0,
    }
  } catch {
    return null
  }
}

/** 解析 subscription-userinfo 响应头：upload=1; download=2; total=3; expire=4 */
export function parseUserInfo(header: string): { upload?: number; download?: number; total?: number; expire?: number } {
  const out: { upload?: number; download?: number; total?: number; expire?: number } = {}
  const re = /(upload|download|total|expire)\s*=\s*(\d+)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(header)) !== null) {
    out[m[1].toLowerCase() as 'upload' | 'download' | 'total' | 'expire'] = Number(m[2])
  }
  return out
}

/* ---------- 写入（纯文本操作，不改动其他段落） ---------- */

export function setProviderUrl(text: string, name: string, url: string): EditResult {
  const block = findProviderBlock(text, name)
  if (!block) return { ok: false, error: '找不到这个订阅' }
  const lines = text.split('\n')
  let idx = -1
  for (let i = block[0]; i < block[1]; i++) {
    if (/^\s*url:\s*/.test(lines[i])) {
      idx = i
      break
    }
  }
  if (idx < 0) return { ok: false, error: '这个订阅没有 url 行' }
  const indent = ' '.repeat(indentOf(lines[idx]))
  lines[idx] = `${indent}url: '${url.replace(/'/g, "''")}'`
  return { ok: true, text: lines.join('\n') }
}

export function insertProvider(text: string, name: string, url: string): EditResult {
  const lines = text.split('\n')
  const sec = findSection(lines, 'proxy-providers')
  if (!sec) return { ok: false, error: 'config.yaml 里找不到 proxy-providers 段' }
  const [s, e] = sec
  const childIndent = childIndentOf(lines, s, e)

  // 优先克隆现成订阅块：这样 interval / health-check / 其它字段全都跟着来，
  // 不依赖 `<<: *BaseProvider` 锚点是否存在。
  const template = firstProviderBlock(lines, s, e, childIndent)
  let block: string[]
  if (template) {
    const tpl = lines.slice(template[0], template[1])
    while (tpl.length && !tpl[tpl.length - 1].trim()) tpl.pop()
    const urlIdx = tpl.findIndex((l) => /^\s*url:\s*/.test(l))
    if (urlIdx < 0) return { ok: false, error: '模板订阅里没有 url 行' }
    const keyIndent = indentOf(tpl[0])
    tpl[0] = `${' '.repeat(keyIndent)}${scalar(name)}:`
    tpl[urlIdx] = `${' '.repeat(indentOf(tpl[urlIdx]))}url: '${url.replace(/'/g, "''")}'`
    block = tpl
  } else {
    const p = childIndent > 0 ? childIndent : 2
    block = [
      `${' '.repeat(p)}${scalar(name)}:`,
      `${' '.repeat(p + 2)}type: http`,
      `${' '.repeat(p + 2)}url: '${url.replace(/'/g, "''")}'`,
      `${' '.repeat(p + 2)}interval: 86400`,
      `${' '.repeat(p + 2)}proxy: DIRECT`,
      `${' '.repeat(p + 2)}health-check:`,
      `${' '.repeat(p + 4)}enable: true`,
      `${' '.repeat(p + 4)}url: https://cp.cloudflare.com/generate_204`,
      `${' '.repeat(p + 4)}interval: 300`,
    ]
  }

  let insertAt = e
  while (insertAt > s + 1 && !lines[insertAt - 1].trim()) insertAt--
  lines.splice(insertAt, 0, ...block, '')
  return { ok: true, text: lines.join('\n') }
}

export function removeProvider(text: string, name: string): EditResult {
  const block = findProviderBlock(text, name)
  if (!block) return { ok: false, error: '找不到这个订阅' }
  const lines = text.split('\n')
  lines.splice(block[0], block[1] - block[0])
  return { ok: true, text: lines.join('\n').replace(/\n{3,}/g, '\n\n') }
}
