# akashaProxy（WebUI 重制版）

Mihomo 内核的 Android 终端透明代理模块，支持 TProxy / TUN。本仓库是重制版：保留上游的脚本骨架与内核管理逻辑，界面与维护能力重写，并修掉了上游脚本里的一批确定性缺陷。

- 模块版本：`v4.3-webui-20261209`（versionCode 2026120905）
- 内置内核：mihomo v1.19.34（arm64-v8）
- 作者：akashaProxy developer & Gz319

## 做了什么

- **WebUI 重写**（Next.js 静态导出 + KernelSU 的 `ksu.exec`）：运行状态、排除/代理列表、订阅增删改与用量、配置规模、设备/模块信息、日志折叠、设置开关、一键自检、配置备份/恢复、内核回滚。
- **脚本修复**：`-t` 预检恒真、停止不等待、升级不校验不备份、`& >` 重定向失效、`${ABI}` 未定义、`uid=uids` 缺 `$`、卸载删错链名、DNS 规则重复插入、三种 proxy 脚本跳转重复、`tun.proxy` 的 `==` 误用等 24 处（详见 `docs/代码核查报告-v4.2.md`）。
- **安装健壮化**：装完校验内核可执行、yamlcli 可执行、关键脚本齐全；内核坏包自动还原 `mihomo.bak`。
- **自检**：`tools/selftest.sh` 支持 `check`（只读）与 `cycle`（启停循环），按 socks / TUN+auto-route / TUN / 非 TUN 四种接管方式分支判定。
- **离线首启**：安装包自带 GeoIP.dat / GeoSite.dat，缺则补入，已有则保留。

## 目录

```
module/            模块骨架（customize.sh、service.sh、src/scripts、src/tools、src/*.yaml）
webui/             WebUI 源码（Next.js，静态导出）
docs/              变更说明与代码核查报告
build.sh           本地打包（用已有二进制）
.github/workflows  自动构建 + 发 Release
```

仓库里**不含**二进制（内核、curl、yamlcli、zashboard、GeoIP/GeoSite）。想拿可直接刷的包：用 GitHub Actions 构建，或看 Releases。

## 自动构建（推荐）

Actions 页面选 `build-and-release` → `Run workflow`，默认发到 `v4.3`（可在输入框改成新 tag）。它会：

1. 拉 mihomo 最新稳定版内核（arm64-v8）与 GeoIP/GeoSite；
2. 拉 zashboard 面板、静态 curl，`yamlcli` 优先取 release 二进制，拿不到就用 Go 源码编译；
3. `next build` 构建 WebUI 并拷进 `module/webroot`；
4. 隐私门禁：发现 `csnau/xfltd/` 等订阅痕迹直接中止；
5. 打包、算 sha256、发到同名 Release（附构建产物 artifact）。

推 `v*` 标签也会自动跑同一流程。

## 本地构建

```sh
# 依赖：node 22 + pnpm/npm、curl、zip，且已装过本模块（需要 bin/curl、bin/yamlcli）
sh build.sh
# 产物：akashaProxy-full.zip
```

`build.sh` 会：拉内核 → 拉 GeoIP/GeoSite → 下载 zashboard → 构建 WebUI → 从已安装模块拷 `bin/curl`、`bin/yamlcli`（或在 `module/src/bin` 自行放置）→ 打包。

### 只改界面时

```sh
cd webui
npm install
./node_modules/.bin/next build   # 直接调 next，不要用 pnpm build
# 产物在 webui/out/，整体覆盖到模块的 webroot/ 即可
```

`pnpm build` 在 pnpm 10 下会被 ignored-builds 拦掉，所以固定用直接调用写法。

## 刷入

1. KernelSU 里刷 `akashaProxy-v*-full.zip`；Magisk 亦可（安装脚本沿用模块标准格式）。
2. `config.yaml` / `clash.config` / `clash.env` / `packages.list` 不会被覆盖；GeoIP/GeoSite 已有则保留。
3. 内核被覆盖时旧的自动存为 `kernel/mihomo.bak`，可在 WebUI 一键回滚。
4. 装完执行 `sh /data/adb/akashaProxy/tools/selftest.sh check` 体检。

## 配置模板

`module/src/config.example.yaml` 是**完整版模板**（51 个策略组、60 条规则、6 条地区筛选正则、40+ 条 RULE-SET），只做了两件事：

- 订阅链接全部换成占位符 `https://example.com/airport`，不含任何真实机场地址；
- `tun.device` 改成中性的 `akasha`，不再是原作者的设备名。

首次安装时会作为 `config.yaml` 落盘，你把占位符换成自己的订阅即可开箱使用（不装订阅也能启内核，只是没节点）。已存在的 `config.yaml` 永不被覆盖。

## 说明

- 仓库内不含任何个人订阅、密钥、设备标识；构建时有专门的门禁拦这类串。
- `webui/` 未包含锁文件，依赖版本以 `package.json` 为准。
- 回归用例（`test/regress.mjs` 32 项）依赖一份真实 YAML 样本，未随仓库发布。

## 上游

脚本骨架、安装器与配置模板来自 [akashaProxy](https://github.com/akashaProxy/akashaProxy)，本仓库在其基础上重制 WebUI、修复脚本缺陷并做了模板中性化。
