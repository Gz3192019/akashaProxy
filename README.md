# akashaProxy（WebUI 重制版）

Mihomo 内核的 Android 终端透明代理模块，支持 TProxy / TUN。本仓库是重制版的**源码骨架**：保留上游脚本，重写界面与维护能力，并修掉了上游脚本里一批确定性缺陷。

- 模块版本：`v4.3-webui-20261209`（versionCode 2026120905）
- 内置内核：mihomo v1.19.34（arm64-v8）
- 作者：akashaProxy developer & Gz319

## 本版做了什么

- **脚本修复（本仓库包含）**：`-t` 预检恒真、停止不等待、升级不校验不备份、`& >` 重定向失效、`${ABI}` 未定义、`uid=uids` 缺 `$`、卸载删错链名、DNS 规则重复插入、三种 proxy 脚本跳转重复、`tun.proxy` 的 `==` 误用、`clash.env` 每次 source 递归 chmod 等。
- **安装健壮化**：装完校验内核可执行、yamlcli 可执行、关键脚本齐全；内核坏包自动还原 `mihomo.bak`。
- **自检（随发布包）**：`tools/selftest.sh` 支持 `check`（只读）与 `cycle`（启停循环），按 socks / TUN+auto-route / TUN / 非 TUN 四种接管方式分支判定。
- **WebUI（随发布包）**：运行状态、排除包、订阅增删改与用量、配置规模、设备/模块信息、日志折叠、设置开关、一键自检、配置备份/恢复、内核回滚。

## 目录

```
module/            模块骨架（customize.sh、service.sh、src/scripts、src/tools、src/*.yaml）
build.sh           拉取二进制依赖并打包成可刷 zip
```

二进制（内核、curl、yamlcli、zashboard、GeoIP/GeoSite）不入仓库，由 `build.sh` 拉取或从已安装模块拷入。

## 待补

以下内容在发布包（`akashaProxy-v4.3-full.zip`）里，尚未推入仓库：

- `webui/` WebUI 源码（Next.js）
- `module/src/tools/selftest.sh`、`plugins/`、`META-INF/`
- 完整 52 组策略模板（仓库内 `config.example.yaml` 为精简空白版）
- `docs/` 变更说明与代码核查报告

## 刷入

1. KernelSU 里刷 `akashaProxy-v4.3-full.zip`；安装脚本沿用模块标准格式，Magisk 亦可。
2. `config.yaml` / `clash.config` / `clash.env` / `packages.list` 不会被覆盖；GeoIP/GeoSite 已有则保留。
3. 内核被覆盖时旧的自动存为 `kernel/mihomo.bak`，可在 WebUI 一键回滚。
4. 装完执行 `sh /data/adb/akashaProxy/tools/selftest.sh check` 体检。

## 配置

`module/src/config.example.yaml` 是**空白模板**：`proxy-providers` 里只有 `https://example.com/airport` 占位符，不含任何真实机场链接、密钥或个人信息。首次安装时会作为 `config.yaml` 落盘，把占位符换成自己的订阅即可。

## 上游

脚本骨架与命名来自 [akashaProxy](https://github.com/akashaProxy/akashaProxy)，本仓库在其基础上重制 WebUI 并修复脚本缺陷。
