'use client'

import { exec } from 'kernelsu'

export interface RawResult {
  errno: number
  out: string
  err: string
}

/** UTF-8 字符串转 base64，避免中文字符在 shell 里被截断 */
export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

/**
 * 以 root 身份执行一段 shell 脚本。
 * 脚本整体走 base64 传输，彻底躲开单引号/双引号/空格转义问题。
 */
export async function runRoot(script: string): Promise<RawResult> {
  try {
    const b64 = utf8ToBase64(script)
    const p = await exec(`su -c "printf %s ${b64} | base64 -d | sh"`)
    return { errno: p.errno, out: p.stdout ?? '', err: p.stderr ?? '' }
  } catch (err) {
    return { errno: 1, out: '', err: String(err) }
  }
}

/** 原子写文件：先写 .tmp，再 chown/chmod，最后 mv 覆盖 */
export async function writeFileAtomic(path: string, content: string): Promise<RawResult> {
  const b64 = utf8ToBase64(content)
  return runRoot(
    `printf '%s' '${b64}' | base64 -d > '${path}.tmp' && chown root:root '${path}.tmp' && chmod 644 '${path}.tmp' && mv -f '${path}.tmp' '${path}'`,
  )
}

/** 把任意字符串安全地变成 shell 单引号字面量 */
export function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/** 结论化的执行结果：成功返回 trim 后的 stdout，失败返回 null（不吞掉“失败”和“空值”的区别） */
export async function runRootOk(script: string): Promise<string | null> {
  const r = await runRoot(script)
  return r.errno === 0 ? r.out.trim() : null
}
