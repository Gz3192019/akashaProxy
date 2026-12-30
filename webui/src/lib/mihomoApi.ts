import type { CoreMode, ProxyGroupInfo } from './types';
import { isRealKsu, shellHttpRequest } from './bridge';

export interface ApiClientConfig {
  port: number;
  secret: string;
}

export class MihomoApi {
  base: string;
  secret: string;
  headers: Record<string, string>;

  constructor(port: number, secret: string) {
    this.base = `http://127.0.0.1:${port}`;
    this.secret = secret;
    this.headers = secret ? { Authorization: `Bearer ${secret}` } : {};
  }

  private async req<T>(path: string, init?: RequestInit, timeoutMs = 6000): Promise<T> {
    // 真机 KSU WebView 环境：直接 fetch 127.0.0.1 会被 WebView CORS 预检 / 私有网络访问策略拦截，
    // 改走 root shell 的 curl --noproxy 请求本地控制器，彻底绕开浏览器网络沙箱。
    if (isRealKsu()) {
      const { status, body } = await shellHttpRequest({
        method: init?.method || 'GET',
        url: `${this.base}${path}`,
        secret: this.secret,
        body: typeof init?.body === 'string' ? init.body : undefined,
        timeoutMs,
      });
      if (status < 200 || status >= 300) {
        const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 90);
        throw new Error(`HTTP ${status}${snippet ? ': ' + snippet : ''}`);
      }
      if (status === 204 || !body.trim()) return undefined as T;
      return JSON.parse(body) as T;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.base}${path}`, {
        ...init,
        headers: { ...this.headers, ...(init?.headers || {}) },
        signal: ctrl.signal,
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (res.status === 204) return undefined as T;
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) return (await res.json()) as T;
      return undefined as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async version(): Promise<{ meta?: boolean; version?: string }> {
    return this.req('/version', undefined, 1800);
  }

  async connections(): Promise<{ uploadTotal: number; downloadTotal: number; count: number }> {
    const r = await this.req<{ uploadTotal?: number; downloadTotal?: number; connections?: unknown[] }>(
      '/connections',
      undefined,
      3500,
    );
    return {
      uploadTotal: r.uploadTotal || 0,
      downloadTotal: r.downloadTotal || 0,
      count: Array.isArray(r.connections) ? r.connections.length : 0,
    };
  }

  async groups(): Promise<ProxyGroupInfo[]> {
    const r = await this.req<{
      proxies: Record<string, { type: string; now?: string; all?: string[]; hidden?: boolean }>;
    }>('/proxies', undefined, 6000);
    const out: ProxyGroupInfo[] = [];
    const groupTypes = new Set(['Selector', 'URLTest', 'Fallback', 'LoadBalance']);
    for (const [name, v] of Object.entries(r.proxies || {})) {
      if (!groupTypes.has(v.type) || !v.all?.length) continue;
      if (name === 'GLOBAL' || name === 'DIRECT') continue;
      out.push({
        name,
        type: v.type,
        now: v.now || '',
        all: v.all,
        hidden: !!v.hidden,
      });
    }
    return out;
  }


  /** 一次 /proxies 请求同时提取策略组与历史延迟，避免重复拉取大 JSON */
  async groupsWithDelays(): Promise<{ groups: ProxyGroupInfo[]; delays: Map<string, number | null> }> {
    const r = await this.req<{
      proxies: Record<string, { type: string; now?: string; all?: string[]; hidden?: boolean; history?: Array<{ time: string; delay: number }> }>;
    }>('/proxies', undefined, 10000);
    const out: ProxyGroupInfo[] = [];
    const delays = new Map<string, number | null>();
    const groupTypes = new Set(['Selector', 'URLTest', 'Fallback', 'LoadBalance']);
    for (const [name, v] of Object.entries(r.proxies || {})) {
      const last = v.history?.[v.history.length - 1];
      delays.set(name, last && last.delay > 0 ? last.delay : null);
      if (groupTypes.has(v.type) && v.all?.length && name !== 'GLOBAL' && name !== 'DIRECT') {
        out.push({ name, type: v.type, now: v.now || '', all: v.all, hidden: !!v.hidden });
      }
    }
    return { groups: out, delays };
  }

  async delayMap(): Promise<Map<string, number | null>> {
    const r = await this.req<{
      proxies: Record<string, { history?: Array<{ time: string; delay: number }> }>;
    }>('/proxies', undefined, 6000);
    const map = new Map<string, number | null>();
    for (const [name, v] of Object.entries(r.proxies || {})) {
      const last = v.history?.[v.history.length - 1];
      map.set(name, last && last.delay > 0 ? last.delay : null);
    }
    return map;
  }

  async select(group: string, name: string): Promise<void> {
    await this.req(`/proxies/${encodeURIComponent(group)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
  }

  async testGroup(group: string): Promise<void> {
    await this.req(
      `/group/${encodeURIComponent(group)}/delay?url=${encodeURIComponent('https://www.gstatic.com/generate_204')}&timeout=5000`,
      undefined,
      18000,
    );
  }

  async testNode(name: string): Promise<number> {
    const r = await this.req<{ delay?: number }>(
      `/proxies/${encodeURIComponent(name)}/delay?url=${encodeURIComponent('https://www.gstatic.com/generate_204')}&timeout=5000`,
      undefined,
      10000,
    );
    return r?.delay ?? 0;
  }

  async configsMode(): Promise<CoreMode> {
    const r = await this.req<{ mode?: string }>('/configs', undefined, 3500);
    const mode = (r?.mode || '').toLowerCase();
    return mode === 'global' ? 'global' : mode === 'direct' ? 'direct' : 'rule';
  }

  async patchMode(mode: CoreMode): Promise<void> {
    await this.req('/configs', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
  }

  async updateProvider(name: string): Promise<void> {
    await this.req(
      `/providers/proxies/${encodeURIComponent(name)}`,
      { method: 'PUT' },
      60000,
    );
  }
}
