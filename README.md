# akashaProxy（WebUI 重制版）

Mihomo 内核的 Android 终端透明代理模块，支持 TProxy / TUN。本仓库保留上游的脚本骨架与内核管理逻辑，重写了界面，并修掉上游脚本里的一批确定性缺陷。

- 模块版本：`v5.3-robust-20261231l9`（versionCode 2026122621）
- 内置内核：mihomo（arm64-v8，构建时拉取最新稳定版）
- 作者：akashaProxy developer & Gz319

## 做了什么

- **全新 WebUI**（Vue 3 + miuix-vue + Vite 静态构建 + KernelSU 的 `ksu.exec`）：HyperOS 风格界面；运行状态与实时速率、策略组/节点选择与延迟测速、订阅增删改与用量、应用分流（中文应用多选）、工具箱（日志、自检、配置备份/恢复、内核回滚）、底部抽屉与二级页、深色/主题色、平板侧栏布局。
- **TUN 异常退出守护**：新增 `scripts/tun.guard`，代理运行期间巡检内核；异常退出时保存崩溃日志到 `run/kernel.crash.last.log`，清理残留的 9000~9010 ip rule 恢复直连，并自动尝试重启一次，避免异常退出后“部分应用断网、控制器失联”。
- **残留路由清理**：`clash.env` 新增 `cleanup_stale_tun_rules()`，启动前与停止后清理残留 TUN 路由规则。
- **脚本修复**：`-t` 预检恒真、停止不等待、升级不校验不备份、`& >` 重定向失效、`${ABI}` 未定义、`uid=uids` 缺 `$`、卸载删错链名、DNS 规则重复插入、三种 proxy 脚本跳转重复、`tun.proxy` 的 `==` 误用、`clash.tool` getopts 吞退出码等。
- **安装健壮化**：装完校验内核可执行、yamlcli 可执行、关键脚本齐全；内核坏包自动还原 `mihomo.bak`；已有配置不覆盖；预检失败时自动用包内 GeoIP/GeoSite 修复损坏的 geodata（旧文件备份 `*.bak-geo`）。
- **自检**：`tools/selftest.sh` 支持 `check`（只读）与 `cycle`（启停循环）。
- **离线首启**：安装包自带 GeoIP.dat / GeoSite.dat，缺则补入，已有则保留。

## 目录

```
module/            模块骨架（customize.sh、service.sh、src/scripts、src/tools、src/config.example.yaml）
webui/             WebUI 源码（Vue 3 + miuix-vue + Vite）；接手与 UI 约束见 webui/AGENTS.md
docs/              变更说明与代码核查报告
build.sh           本地打包（用已有二进制）
.github/workflows  自动构建 + 发 Release
```

仓库里**不含**二进制（内核、curl、yamlcli、zashboard、GeoIP/GeoSite）。想拿可直接刷的包：用 GitHub Actions 构建，或看 Releases。

## 自动构建（推荐）

Actions 页面选 `build-and-release` → `Run workflow`，默认发到 `v5.3`（可在输入框里改成新 tag）。它会：

1. 拉 mihomo 最新稳定版内核（arm64-v8）与 GeoIP/GeoSite；
2. 拉 zashboard 面板、静态 curl，`yamlcli` 优先取 release 二进制，拿不到就用 Go 源码编译；
3. `npm run build` 构建 WebUI 并拷进 `module/webroot`；
4. 把 `module/src/config.example.yaml` 拷成包内 `src/config.yaml`；
5. 隐私门禁：发现 `csnau/xfltd/` 等订阅痕迹直接中止；
6. 打包、算 sha256、发到同名 Release（附构建产物 artifact）。

推 `v*` 标签也会自动跑同一流程。

## 本地构建

```sh
# 依赖：node 22、curl、unzip、zip，且已装过本模块（需要 bin/curl、bin/yamlcli）
cd webui && npm install --no-audit --no-fund && cd ..
sh build.sh
# 产物：akashaProxy-full.zip
```

`build.sh` 会：拉内核 → 拉 GeoIP/GeoSite → 下载 zashboard → 构建 WebUI → 从已安装模块拷 `bin/curl`、`bin/yamlcli`（或自行放到 `module/src/bin`）→ 用模板配置打包。

### 只改界面时

```sh
cd webui
npm install
npm run build
# 产物在 webui/dist/，整体覆盖到模块的 webroot/ 即可
```

## 刷入

1. KernelSU / Magisk 里刷 `akashaProxy-full.zip`。
2. 首次安装写入模板配置 `config.yaml`（订阅占位符 `https://example.com/airport`），在 WebUI「订阅」里替换成自己的订阅即可；已有 `config.yaml` / `clash.config` / `packages.list` 不会被覆盖。
3. 内核被覆盖时旧的自动存为 `kernel/mihomo.bak`，可在 WebUI 一键回滚。
4. 装完执行 `sh /data/adb/akashaProxy/tools/selftest.sh check` 体检。

## 配置

`module/src/config.example.yaml` 是**空白模板**：订阅位置只有 `https://example.com/airport` 占位符，不含任何真实机场链接或密钥。公开包只带这份模板，不含任何个人订阅。

## 上游

脚本骨架与命名来自 [akashaProxy](https://github.com/akashaProxy/akashaProxy)，本仓库在其基础上重制 WebUI 并修复脚本缺陷。
