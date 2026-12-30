import type { AppItem, BackupFile, ProxyGroupInfo, SubscriptionInfo } from './types';

// 演示环境：非 KSU 桥接环境（如普通浏览器或设计预览）下自动启用。
// 所有订阅 token / 密钥均为脱敏假数据，用于呈现完整视觉与交互效果。
export const DEMO_SUBS_URLS: Record<string, string> = {
  机场A: 'https://demo-a.example.com/sub?token=demo01',
  机场B: 'https://demo-b.example.com/sub/demo02',
  机场C: 'https://demo-c.example.com/sub/demo03',
  机场D: 'https://demo-d.example.com/sub/demo04',
  机场E: 'https://demo-e.example.com/sub/demo05',
  机场F: 'https://demo-f.example.com/sub/demo06',
  机场G: 'https://demo-g.example.com/sub/demo07',
};

export const DEMO_SUBS_META: Record<string, { prefix: string; uploadGB: number; downloadGB: number; totalGB: number; expireDays: number }> = {
  机场A: { prefix: '[A] ', uploadGB: 18.6, downloadGB: 142.8, totalGB: 500, expireDays: 24 },
  机场B: { prefix: '[B] ', uploadGB: 4.2, downloadGB: 38.4, totalGB: 300, expireDays: 15 },
  机场C: { prefix: '[C] ', uploadGB: 62.5, downloadGB: 412.3, totalGB: 1024, expireDays: 68 },
  机场D: { prefix: '[D] ', uploadGB: 12.1, downloadGB: 96.2, totalGB: 400, expireDays: 132 },
  机场E: { prefix: '[E] ', uploadGB: 2.8, downloadGB: 19.5, totalGB: 200, expireDays: 9 },
  机场F: { prefix: '[F] ', uploadGB: 30.4, downloadGB: 210.7, totalGB: 800, expireDays: 210 },
  机场G: { prefix: '[G] ', uploadGB: 1.1, downloadGB: 8.9, totalGB: 200, expireDays: 190 },
};

const HK_NODES = [
  '[A] 香港 05 | IEPL 专线',
  '[A] 香港 03 | 家宽原生',
  '[B] 香港 HKG-2 | 极速',
  '[C] 香港 12 | 跨境专线',
  '[D] 香港 04 | 低延迟',
  '[F] 香港 A3 · 原生IP',
  '[E] 香港 08 | 标准BGP',
  '[B] 香港 HKG-1 · 流媒体解锁',
];

const OTHER_NODES: Record<string, string[]> = {
  台湾: ['[A] 台湾 台北 01 | 原生IP', '[B] 台湾 TW-2', '[C] 台湾 06 · 专线', '[F] 台湾 动态IP'],
  日本: ['[A] 日本 东京 09 | 软银', '[B] 日本 NRT-3 · 原生', '[C] 日本 02 | IIJ 专线', '[E] 东京 BGP-05'],
  韩国: ['[A] 韩国 首尔 02 | 原生', '[B] 韩国 ICN-1', '[F] 韩国 SK 宽带'],
  新加坡: ['[A] 新加坡 07 | CN2', '[C] 新加坡 03 · 专线', '[B] 新加坡 SIN-5', '[E] 新加坡 01'],
  美国: ['[A] 美国 圣何塞 11 | CN2 GIA', '[B] 美国 洛杉矶 09 · 原生', '[C] 美西 03 | 9929', '[F] 美国 家宽 07', '[E] 美东 纽约 02'],
  英国: ['[A] 英国 伦敦 02', '[B] 英国 LHR-4', '[E] 英国 01'],
  欧洲: ['[A] 德国 法兰克福 06', '[C] 法国 巴黎 03', '[E] 荷兰 阿姆斯特丹'],
};

export class DemoEngine {
  running = true;
  coreMode: 'rule' | 'global' | 'direct' = 'rule';
  now = '香港自动';
  proxyMap: Record<string, string> = {};
  groupDelay: Record<string, number> = {};
  groups: ProxyGroupInfo[] = [];
  subs: SubscriptionInfo[] = [];
  selectedPackages = new Set([
    'com.ss.android.ugc.aweme',
    'com.ss.android.ugc.aweme.lite',
    'com.tencent.mm',
    'com.bilibili.nslg',
    'com.tencent.tmgp.cf',
    'com.tencent.tmgp.pubgmhd',
  ]);
  clashCfg: Record<string, string> = {
    self_start: 'true',
    udp: 'true',
    disable_ipv6: 'false',
    auto_config: 'true',
    auto_tun: 'true',
    auto_updateSubcript: 'false',
    proxyGoogle: 'false',
    restart_update: 'true',
    mode: 'blacklist',
    ghproxy: 'https://gh-proxy.com/',
  };
  private tickCount = 0;

  constructor() {
    this.initGroups();
    this.initSubs();
  }

  private mkGroup(name: string, type: string, now: string, all: string[]): ProxyGroupInfo {
    return { name, type, now, all };
  }

  private initGroups() {
    const allRegion = Object.keys(OTHER_NODES);
    for (const [region, nodes] of Object.entries({ 香港: HK_NODES, ...OTHER_NODES })) {
      const autoName = `${region}自动`;
      const gDelay = region === '香港' ? 42 : region === '新加坡' ? 56 : 68;
      this.groupDelay[autoName] = gDelay;
      this.groups.push(this.mkGroup(autoName, 'URLTest', nodes[0], [autoName, ...nodes.filter((n) => n !== autoName)].filter((n) => n !== autoName).length ? nodes : nodes));
      this.groups[this.groups.length - 1].all = nodes;
      nodes.forEach((n, i) => {
        if (!(n in this.groupDelay)) {
          const base = region === '香港' ? 38 : region === '日本' ? 62 : region === '台湾' ? 48 : region === '新加坡' ? 65 : 145;
          this.groupDelay[n] = base + i * 11;
        }
      });
    }
    this.proxyMap['香港'] = '香港自动';
    this.proxyMap['台湾'] = '台湾自动';
    this.proxyMap['日本'] = '日本自动';
    this.proxyMap['新加坡'] = '新加坡自动';
    this.proxyMap['美国'] = '美国自动';
    this.proxyMap['全局代理'] = '香港自动';
    this.proxyMap['谷歌服务'] = '香港自动';
    this.proxyMap['Play 商店下载'] = '香港自动';
    this.proxyMap['国际媒体'] = '日本自动';
    this.proxyMap['GitHub 加速'] = '香港自动';
    this.proxyMap['AI 服务'] = '日本自动';
    this.proxyMap['故障转移'] = HK_NODES[0];
    this.proxyMap['手动选择'] = HK_NODES[1];
    this.proxyMap['直接连接'] = 'DIRECT';

    const coreGroups: ProxyGroupInfo[] = [
      this.mkGroup('全局代理', 'Selector', this.proxyMap['全局代理'], ['香港自动', '香港', '故障转移', ...allRegion.map((r) => `${r}自动`), '台湾', '日本', '新加坡', '美国', '手动选择', 'DIRECT']),
      this.mkGroup('香港', 'Selector', '香港自动', ['香港自动', ...HK_NODES, '香港均衡-散列', '香港均衡-轮询']),
      this.mkGroup('谷歌服务', 'Selector', '香港自动', ['香港自动', '台湾', '新加坡', '日本', '全局代理', 'DIRECT']),
      this.mkGroup('Play 商店下载', 'Selector', '香港自动', ['香港自动', '新加坡自动', '日本自动', '直接连接']),
      this.mkGroup('AI 服务', 'Selector', '日本自动', ['日本自动', '美国自动', '新加坡自动', '手动选择']),
      this.mkGroup('GitHub 加速', 'Selector', '香港自动', ['香港自动', '故障转移', '香港', '日本自动', 'DIRECT']),
      this.mkGroup('国际媒体', 'Selector', '日本自动', ['日本自动', '香港自动', '台湾自动', '新加坡自动']),
      this.mkGroup('故障转移', 'Fallback', HK_NODES[0], [...HK_NODES, ...OTHER_NODES['新加坡']]),
      this.mkGroup('手动选择', 'Selector', HK_NODES[1], [...HK_NODES, ...OTHER_NODES['新加坡'], ...OTHER_NODES['日本'], ...OTHER_NODES['美国']]),
    ];
    // 与真实 v11 配置对齐：香港自动是 URLTest 组，成员为香港具体节点池，now 为当前自动选中的具体节点
    const hkPool = HK_NODES.length ? HK_NODES : ['香港 01'];
    coreGroups.push(this.mkGroup('香港自动', 'URLTest', this.groupDelay[hkPool[2]] && this.groupDelay[hkPool[2]] < this.groupDelay[hkPool[0]] ? hkPool[2] : hkPool[0], hkPool));
    // 把地区手动 Selector 与地区自动 URLTest 组补齐
    for (const r of allRegion) {
      if (r === '香港') {
        // 香港手动组前面已建，补充池保持完整
      } else {
        const pool = (OTHER_NODES[r] && OTHER_NODES[r].length) ? OTHER_NODES[r] : hkPool;
        coreGroups.push(this.mkGroup(r, 'Selector', `${r}自动`, [`${r}自动`, ...pool]));
      }
      const pool = (r === '香港' ? HK_NODES : (OTHER_NODES[r] || hkPool));
      coreGroups.push(this.mkGroup(`${r}自动`, 'URLTest', pool[0], pool));
    }
    // 排序：常用置顶
    const order = ['全局代理', '香港自动', '香港', '谷歌服务', 'Play 商店下载', 'GitHub 加速', 'AI 服务', '日本自动', '新加坡自动', '台湾自动', '美国自动', '国际媒体', '故障转移', '手动选择'];
    const all = [...coreGroups];
    for (const r of ['韩国自动', '韩国', '英国自动', '英国', '欧洲自动', '欧洲']) {
      const match = all.find((g) => g.name === r) || this.groups.find((g) => g.name === r);
      if (match && !all.includes(match)) all.push(match);
    }
    this.groups = [...all.filter((g) => order.includes(g.name)).sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)), ...all.filter((g) => !order.includes(g.name))];
  }

  private initSubs() {
    const now = Date.now();
    this.subs = Object.entries(DEMO_SUBS_META).map(([name, m]) => ({
      name,
      url: DEMO_SUBS_URLS[name],
      upload: m.uploadGB * 1024 * 1024 * 1024,
      download: m.downloadGB * 1024 * 1024 * 1024,
      total: m.totalGB * 1024 * 1024 * 1024,
      expire: now + m.expireDays * 86400000,
      queriedAt: now - 360000,
    }));
  }

  // 实时速率模拟：正弦波叠加噪声，视觉曲线自然起伏
  sampleSpeed(): { up: number; down: number } {
    if (!this.running) return { up: 0, down: 0 };
    this.tickCount++;
    const t = this.tickCount;
    const wave = Math.sin(t / 2.4) * 0.5 + Math.sin(t / 6.5) * 0.35 + 0.9;
    const burst = Math.sin(t / 1.3) > 0.82 ? 2.8 * Math.abs(Math.cos(t * 0.7)) : 0;
    const down = (wave * 1.8 + burst) * 1024 * 1024 * (0.85 + Math.random() * 0.3);
    const up = (0.12 + Math.abs(Math.sin(t / 3.2)) * 0.35 + Math.random() * 0.15) * 1024 * 1024;
    return { up: Math.round(up), down: Math.round(down) };
  }

  connectionsCount(): number {
    if (!this.running) return 0;
    return Math.round(128 + 22 * Math.sin(this.tickCount / 4) + Math.random() * 8);
  }

  groupsWithNow(): ProxyGroupInfo[] {
    return this.groups.map((g) => ({
      ...g,
      now: g.type === 'URLTest' ? this.bestNodeFor(g.name) || this.proxyMap[g.name] || g.now : this.proxyMap[g.name] || g.now,
    }));
  }

  private bestNodeFor(autoGroup: string): string {
    // 自动组返回其对应区域节点中延迟最低的一个，贴合 url-test 真实行为
    const pool = this.groups.find((g) => g.name === autoGroup)?.all || HK_NODES;
    let best = pool[0];
    let bestD = Infinity;
    for (const n of pool) {
      const d = this.groupDelay[n] ?? 999;
      if (d > 0 && d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  nodeDelayMap(): Map<string, number | null> {
    const m = new Map<string, number | null>();
    m.set('DIRECT', 4);
    for (const [k, v] of Object.entries(this.groupDelay)) m.set(k, v);
    for (const g of this.groups) {
      if (!m.has(g.name)) {
        m.set(g.name, this.groupDelay[g.now] ?? 66);
      }
    }
    return m;
  }

  selectNode(group: string, target: string) {
    if (group.endsWith('自动')) {
      // url-test 组在 mihomo 里不可手动改成员，UI 只读显示；此处允许对 select 组切换
      this.proxyMap[group] = target;
    } else {
      this.proxyMap[group] = target;
    }
  }

  async testGroup(group: string) {
    await new Promise((r) => setTimeout(r, 700));
    const g = this.groups.find((x) => x.name === group);
    if (!g) return;
    for (const n of g.all) {
      if (n === 'DIRECT') {
        this.groupDelay['DIRECT'] = 4;
        continue;
      }
      const prev = this.groupDelay[n] ?? 120;
      const jitter = (Math.random() - 0.45) * 32;
      this.groupDelay[n] = Math.max(22, Math.round(prev * 0.7 + jitter));
    }
  }

  candidates(): AppItem[] {
    const raw: Array<[string, string, boolean]> = [
      ['com.tencent.mm', '微信', false],
      ['com.tencent.mobileqq', 'QQ', false],
      ['com.ss.android.ugc.aweme', '抖音', false],
      ['com.ss.android.ugc.aweme.lite', '抖音极速版', false],
      ['com.xingin.xhs', '小红书', false],
      ['tv.danmaku.bili', '哔哩哔哩', false],
      ['com.bilibili.nslg', '三国：谋定天下', false],
      ['com.tencent.tmgp.pubgmhd', '和平精英', false],
      ['com.tencent.tmgp.cf', '穿越火线', false],
      ['com.tencent.jkchess', '金铲铲之战', false],
      ['com.tencent.tmgp.dfm', '三角洲行动', false],
      ['com.taobao.taobao', '淘宝', false],
      ['com.jingdong.app.mall', '京东', false],
      ['com.xunmeng.pinduoduo', '拼多多', false],
      ['com.sankuai.meituan', '美团', false],
      ['com.netease.cloudmusic', '网易云音乐', false],
      ['com.re.music', 'Remusic', false],
      ['com.luna.music', '汽水音乐', false],
      ['com.sina.weibo', '微博', false],
      ['com.zhihu.android', '知乎', false],
      ['cn.soulapp.android', 'Soul', false],
      ['com.eg.android.AlipayGphone', '支付宝', false],
      ['com.autonavi.minimap', '高德地图', false],
      ['com.sdu.didi.psnger', '滴滴出行', false],
      ['com.MobileTicket', '铁路12306', false],
      ['com.xiaomi.smarthome', '米家', false],
      ['com.larksuite.suite', '飞书', false],
      ['com.deepseek.chat', 'DeepSeek', false],
      ['com.android.vending', 'Google Play 商店', true],
      ['com.google.android.gms', 'Google Play 服务', true],
      ['com.google.android.gsf', 'Google 服务框架', true],
      ['com.google.android.gm', 'Gmail', false],
      ['com.google.android.youtube', 'YouTube', false],
      ['com.google.android.googlequicksearchbox', 'Google 搜索', true],
      ['com.google.android.apps.photos', 'Google 相册', false],
      ['com.google.android.apps.translate', 'Google 翻译', false],
      ['com.android.chrome', 'Chrome', false],
      ['org.telegram.messenger', 'Telegram', false],
      ['org.telegram.auxiliary', 'TAuxiliary', false],
      ['com.openai.chatgpt', 'ChatGPT', false],
      ['com.twitter.android', 'X (Twitter)', false],
      ['com.android.providers.downloads', '下载管理器', true],
      ['com.xiaomi.market', '小米应用商店', true],
      ['com.miui.browser', '小米浏览器', true],
      ['com.miui.gallery', '相册', true],
      ['com.miui.camera', '相机', true],
      ['com.miui.home', '系统桌面', true],
      ['com.android.settings', '设置', true],
      ['com.miui.voiceassist', '小爱同学', true],
      ['com.xiaomi.push.service', '推送服务', true],
    ];
    return raw.map(([pkg, label, isSystem]) => ({
      pkg,
      label,
      isSystem,
      checked: this.selectedPackages.has(pkg),
    }));
  }

  selftestText(): string {
    const m = this.clashCfg.mode || 'blacklist';
    return [
      '',
      '== 1. 文件与二进制 ==',
      '  [PASS] config.yaml 存在',
      '  [PASS] clash.config 存在',
      '  [PASS] packages.list 存在',
      '  [PASS] kernel/mihomo 存在',
      '  [PASS] bin/yamlcli 可执行',
      '  [PASS] bin/curl 可执行',
      '  [PASS] 内核可运行：Mihomo Meta v1.19.42 android arm64',
      '',
      '== 2. 两套目录一致性（模块目录 vs 数据目录） ==',
      '  [PASS] 模块目录与数据目录脚本一致',
      '',
      '== 3. 配置语法 ==',
      '  [PASS] config.yaml 通过 mihomo -t',
      '',
      '== 4. 运行状态 ==',
      this.running ? '  [PASS] 进程在跑，PID=8412' : '  [WARN] 进程未运行（后续启停检查需要先启动）',
      '  [PASS] 进程镜像：/data/adb/akashaProxy/kernel/mihomo',
      this.running ? '  [PASS] 控制面板 9090 正常（需 secret 认证通过）' : '  [FAIL] 控制面板 9090 无响应',
      '',
      '== 5. 规则残留与接管方式 ==',
      '    TUN=true auto-route=true auto-redirect=true 设备=mihoyo',
      '    mangle 相关 0 条 / nat 相关 0 条 / PREROUTING 跳转 0 条 / FORWARD(mihoyo) 2 条',
      '  [PASS] PREROUTING 跳转未重复',
      this.running ? '  [PASS] TUN + auto-route：由核心接管，mangle 为 0 属预期' : '  [WARN] 内核未启动，跳过接管检查',
      this.running ? '  [PASS] FORWARD 放行规则存在（2 条）' : '',
      this.running ? '  [WARN] IPv6 处于开启状态：在公共 Wi-Fi 下若出现连接异常，可尝试开启「禁用 IPv6」' : '',
      `    分流模式=${m}`,
      '',
      '== 6. 权限与定时任务 ==',
      '    0644 root:root  config.yaml',
      '    0644 root:root  clash.config',
      '    当前 cron 条目 1 条',
      '  [PASS] cron 条目数量正常',
      '',
      '== 出口与 DNS 实测 ==',
      this.running ? '  [PASS] HTTPS 出口连通（204）' : '  [WARN] HTTPS 出口未返回 204',
      this.running ? '  [PASS] 域名解析与 HTTPS 请求正常（百度 200）' : '',
      '',
      this.running ? '== 结果 == PASS=22 FAIL=0 WARN=0' : '== 结果 == PASS=15 FAIL=1 WARN=3',
      this.running ? '没有硬性失败。WARN 项建议看一眼，但不一定影响使用。' : '有 1 项未通过，请检查代理进程。',
      '',
    ].filter((l) => l !== '' || Math.random() > -1).join('\n');
  }

  logLines(): string {
    const lines = [
      'info: mihomo Meta v1.19.42 linux/arm64 with gVisor stack started',
      'info: 代理模式: rule（TUN 设备 mihoyo 已就绪）',
      'info: tun 已自动覆写运行配置：黑名单模式',
      'info: [RuleProvider] 规则集加载完成 (MRS cache hit)',
      'info: [TCP] 192.168.31.16:49211 --> www.google.com:443 using 香港自动/[A] 香港 05 | IEPL 专线',
      'info: [TCP] 192.168.31.16:49212 --> play.googleapis.com:443 using Play 商店下载/[A] 香港 05',
      'info: [UDP] 192.168.31.16:53201 --> 223.5.5.5:53 match DIRECT',
      'info: 外部控制器 127.0.0.1:9090 正常响应 (HTTP 200)',
      'info: [TCP] 192.168.31.16:49218 --> github.com:443 using GitHub 加速/香港自动',
    ];
    return lines.map((l, i) => `[20:58:${String(10 + i * 4).padStart(2, '0')}]${l}`).join('\n');
  }

  backups(): BackupFile[] {
    return [
      { path: '/sdcard/Download/akasha-backup-20261225-2310.tar.gz', name: 'akasha-backup-20261225-2310.tar.gz', sizeText: '18.4 MB', mtimeText: '昨天 23:10' },
      { path: '/sdcard/Download/akasha-backup-20261220-2045.tar.gz', name: 'akasha-backup-20261220-2045.tar.gz', sizeText: '17.9 MB', mtimeText: '12月20日 20:45' },
    ];
  }
}
