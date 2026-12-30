import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import yaml from 'js-yaml';
import {
  setProviderUrl, listProviders, addProvider, deleteProvider,
  setClashConfigVar, getClashConfigVars, isValidHttpUrl, validateConfigYaml,
} from '../src/lib/yamlEdit.ts';
import { labelForPackage, tileChar } from '../src/lib/appMeta.ts';
import { delayClass, fmtBytes } from '../src/lib/format.ts';

const base = fs.readFileSync(new URL('./fixtures/config.yaml', import.meta.url), 'utf8');

test('模板配置可被 yaml.load 解析且策略组数量稳定', () => {
  const doc = yaml.load(base);
  assert.ok(doc['proxy-providers']);
  assert.ok(Object.keys(doc['proxy-groups']).length >= 40);
});

test('health-check 的测速 url 在顶层 url 之前时，只改 provider 顶层 url 不误伤 health-check', () => {
  const tricky = [
    'proxy-providers:',
    '  测试机场:',
    '    type: http',
    '    health-check:',
    '      enable: true',
    '      url: https://www.gstatic.com/generate_204',
    '      interval: 300',
    "    url: 'https://old.example.com/sub?token=abc'",
    '    path: ./providers/test.yaml',
    '    interval: 86400',
  ].join('\n');
  const out = setProviderUrl(tricky, '测试机场', 'https://new.example.com/api?token=zzz');
  const doc = yaml.load(out);
  assert.equal(doc['proxy-providers']['测试机场'].url, 'https://new.example.com/api?token=zzz');
  assert.equal(doc['proxy-providers']['测试机场']['health-check'].url, 'https://www.gstatic.com/generate_204');
});

test('每个 provider 改 url 后 health-check url 保持不变', () => {
  const orig = yaml.load(base);
  const names = Object.keys(orig['proxy-providers']);
  assert.equal(names.length, 7);
  for (const name of names) {
    const target = `https://sub.example.com/${encodeURIComponent(name)}?token=newtok123`;
    const out = setProviderUrl(base, name, target);
    assert.ok(validateConfigYaml(out).ok);
    const d = yaml.load(out);
    assert.equal(d['proxy-providers'][name].url, target);
    assert.equal(d['proxy-providers'][name]['health-check'].url, orig['proxy-providers'][name]['health-check'].url);
    // 其他 provider 不受影响
    for (const other of names) {
      if (other !== name) assert.equal(d['proxy-providers'][other].url, orig['proxy-providers'][other].url);
    }
  }
});

test('订阅名带冒号或引号时 findProviderBlock 仍正确匹配（未加引号键名）', () => {
  const text = [
    'proxy-providers:',
    '  "A: 极速":',
    '    type: http',
    '    url: https://a.example.com/1',
  ].join('\n');
  const list = listProviders(text);
  assert.equal(list[0].name, 'A: 极速'); assert.equal(list[0].url, 'https://a.example.com/1');
  const out = setProviderUrl(text, 'A: 极速', 'https://b.example.com/2');
  assert.equal(yaml.load(out)['proxy-providers']['A: 极速'].url, 'https://b.example.com/2');
});

test('新增与删除 provider 后 YAML 合法且不残留引用损坏', () => {
  let out = addProvider(base, '新机场测试', 'https://add.example.com/sub?t=1', '新');
  assert.ok(validateConfigYaml(out).ok);
  const d1 = yaml.load(out)['proxy-providers']['新机场测试'];
  assert.equal(d1.url, 'https://add.example.com/sub?t=1');
  assert.ok(d1['health-check'] || d1.interval);
  out = deleteProvider(out, '新机场测试');
  assert.equal(yaml.load(out)['proxy-providers']['新机场测试'], undefined);
  assert.ok(listProviders(out).length === 7);
});

test('setClashConfigVar 保留注释与缩进并插在 source clash.env 之前', () => {
  const cfg = [
    '# 这里是用户注释',
    'udp="false"   # UDP 开关',
    'disable_ipv6="true"',
    '',
    'source /data/adb/akashaProxy/clash.env',
    '# 末尾注释',
    '',
  ].join('\n');
  const next = setClashConfigVar(setClashConfigVar(cfg, 'udp', 'true'), 'self_start', 'false');
  const map = getClashConfigVars(next);
  assert.equal(map.udp, 'true');
  assert.equal(map.disable_ipv6, 'true');
  assert.equal(map.self_start, 'false');
  assert.ok(next.includes('# 这里是用户注释'));
  assert.ok(next.includes('# UDP 开关'));
  assert.ok(next.includes('# 末尾注释'));
  const srcIdx = next.indexOf('source /data/adb');
  assert.ok(next.indexOf('self_start=') < srcIdx);
  // 不会匹配到注释行里的同名键
  const c2 = setClashConfigVar('# udp="true"\nudp="false"\n', 'udp', 'true');
  assert.equal(c2.split('\n')[0], '# udp="true"');
  assert.equal(c2.split('\n')[1], 'udp="true"');
});

test('URL 校验只允许 http/https，拒绝 ss:// 和空链接', () => {
  assert.equal(isValidHttpUrl('https://a.example.com/s?token=1'), true);
  assert.equal(isValidHttpUrl('http://a.example.com/s'), true);
  assert.equal(isValidHttpUrl('ss://YWVzLTEyOC1nY206cGFzcw==@1.2.3.4:8388'), false);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpUrl(''), false);
});

test('应用中文名、首字磁贴与格式化辅助函数', () => {
  assert.equal(labelForPackage('com.tencent.mm'), '微信');
  assert.equal(labelForPackage('com.example.mytool'), 'Mytool');
  assert.ok(tileChar('微信', 'com.tencent.mm') === '微');
  assert.equal(fmtBytes(1024 * 1024 * 1024), '1.0 GB');
  assert.equal(delayClass(85), 'fast');
  assert.equal(delayClass(999), 'slow');
});
