# akashaProxy WebUI 工程约束（给维护者与 AI 接手者）

本目录是运行在 KernelSU / SukiSU 等 Root 管理器内置 WebView 中的模块 WebUI。
技术栈：**Vue 3（`<script setup lang="ts">`）+ Vite + miuix-vue + motion-v**。原 Next.js / React 版本已废弃，不要从旧的 React 代码复制 JSX 或 React Hook 写法。

## 1. 构建与打包约定
- 开发：`npm install --no-audit --no-fund`，`npm run dev`。
- 构建：`npm run build`（内含 `vue-tsc --noEmit` 类型检查，必须零报错零警告后交付），产物输出在 `dist/`。
- `vite.config.ts` 必须保持 `base: './'`：KernelSU 通过 WebViewAssetLoader 以 `https://mui.kernelsu.org/index.html` 加载本目录 `index.html`，资源引用必须是相对路径 `./assets/...`。
- 打包进模块时，用 `dist/` 里的内容整体替换模块根目录的 `webroot/`（即 `module/webroot/index.html` + `module/webroot/assets/...`），不要多套一层 `dist/`。
- `bridge.ts` 中 `import('kernelsu')` 会被 Vite 拆成异步 chunk（`dist/assets/kernelsu-*.js`），打包时必须完整拷贝 `dist/assets/` 下所有文件，不能只拷主 JS/CSS。

## 2. Root 命令与文件写入（安全底线，勿改协议）
- 所有 root shell 调用统一走 `src/lib/bridge.ts` 的 `runRoot`（base64 信封协议：`__AKA_RC__` / `__AKA_OUT__` / `__AKA_ERR__`，落地脚本 `/data/local/tmp/.aka_wui_<tag>.sh`）。**禁止回退为把含 `&`、`?`、`#`、引号的 URL 直接拼进 `ksu.exec` 字符串**——KernelSU `loadUrl`/intent 或 shell 转义会截断 `#` 后的内容（历史 l4 bug）。
- 拼接路径或外部输入进 shell 前必须用 `shQuote`。
- 修改 `config.yaml` 必须走 `store.ts` 的 `writeYamlAtomically`：写 `config.yaml.candidate` → 设备端 `mihomo -t` 预检 → 备份 `config.yaml.before_ui` → 保留原 uid/gid/mode 原子替换。预检失败必须保留原配置并提示原因。
- `config.yaml` 的订阅增删改只替换目标字段/块（`yamlEdit.ts`），保留注释与锚点；改完后调用 `clash.tool -s` 热重载并尝试 `MihomoApi.updateProvider`。
- 文件写操作必须串行化（`enqueueWrite`），防止快速连续点开关互相覆盖 `clash.config` 或 `config.yaml`。

## 3. 主题桥接（miuix-vue 与自定义 HyperOS 皮肤必须同步）
- `src/lib/store.ts` 是唯一主题状态源：`themeMode`（light/dark/system）、`accent`（blue/green/orange/purple）、`isDarkResolved`（当前实际生效的明暗布尔 ref）。
- **不要绕开 store 直接改 `document.documentElement.dataset.theme` 或调第三方主题函数。** 所有切换必须调用 `store.ts` 的 `setThemeMode` / `setAccent`，它们已经同步：
  1. `data-theme` / `data-accent`（自定义 CSS 变量）；
  2. miuix-vue 官方 `setThemeMode()`（切换 `.m-theme-dark` 类）；
  3. 内联 `--m-color-primary` / `--m-color-on-primary`（覆盖 miuix-vue 默认蓝色，跟随自定义强调色）；
  4. `<meta name="theme-color">`（跟随 `--bg`，保证状态栏底色一致）。
- 模板和计算属性里判断深浅色，**必须读 `S.isDarkResolved.value`**（响应式），不要临时调用 `document.documentElement.dataset.theme === 'dark'`（非响应式，切主题不会触发重算）。
- `components/Switch.vue` 给 `MiuixSwitch` 绑定了随主题/强调色变化的 `:key`：因为 motion-v 的 `animate.backgroundColor` 在目标字符串不变时不会重新解析 CSS 变量，**这个 `:key` 不能删**，否则切主题后开关轨道颜色会停留在旧值。

## 4. 安全区（KernelSU 官方 WebView 实测源码行为）
- `bridge.ts` 的 `enableNativeEdgeToEdge(true)` 会加载 `/internal/insets.css` 并调用 `ksu.enableEdgeToEdge(true)`。此时 KernelSU 原生侧只给 WebView 留 **IME（软键盘）内边距**，WebView 本体画在状态栏和底部导航栏后面。
- 系统栏避让值由 KernelSU 以 JS 写入 `<html>` 的 **`--safe-area-inset-top` / `--safe-area-inset-bottom`（以及 `--window-inset-*`）CSS 变量**，而不是标准 `env(safe-area-inset-*)`（后者在 KSU WebView 中为 0）。
- 因此 CSS 中**禁止直接裸写 `env(safe-area-inset-top/bottom)`**；一律使用 `:root` 已定义好的 **`var(--sa-top)` / `var(--sa-bottom)`**（内部已做 `var(--safe-area-inset-*, env(...))` 兜底，兼顾普通浏览器预览）。横屏左右刘海同理用 `--sa-left` / `--sa-right`。
- **同一遮挡只计算一次**：底部安全区由 `.bottom-sheet` 内的最后一层负责——有 `.sheet-footer` 时由 footer 的 `padding-bottom` 吸收；无 footer 时由 `.sheet-body:last-child` 吸收；确认弹窗 `.action-card` 用外部 `margin-bottom: max(10px, var(--sa-bottom))`。不要在父子容器重复加安全区。
- 平板断点 `@media (min-width: 760px)` 覆盖 `.tb-inner` 内边距时，**必须保留 `calc(20px + var(--sa-top))`**，不能写死 `padding-top: 22px`。

## 5. 页面缓存、状态与返回栈
- 主 Tab 切换在 `App.vue` 通过 `<KeepAlive>` 保留组件实例（草稿、筛选条件、滚动位置跨切页保留）。需要切回时刷新的数据用 `onActivated`（参考 `ToolsTab` 日志、`ProxiesTab` 策略组，带时间节流），不要改回纯 `v-if` 销毁重建。
- **返回键**：KernelSU 在 `webView.canGoBack()` 为真时把系统返回键转发为 `webView.goBack()`。所有弹层必须走 `store.ts` 的 `openSheet` / `closeSheet`（`sheet: SheetSpec`）或 `askConfirm` / `closeConfirm`（`confirmSpec`），由 `setupHistoryBack()` 统一压入 `__akaModal` / `__akaGuard` history 记录并处理 `popstate` 与 `aka:sheet-back`。
- 新增抽屉类型：在 `src/lib/types.ts` 的 `SheetSpec` 联合类型里登记，并在 `App.vue` 挂载对应组件（每个抽屉组件做成独立的 `src/components/*.vue` 文件，**不要写在含 `<script setup>` 的 `.vue` 文件的第二个 `<script>` 块里命名导出**——实测在 `v-if` 动态挂载下不会被正确解析渲染）。
- 普通自定义底部抽屉统一复用 `components/BottomSheet.vue`（内置 220ms 退场动画、遮罩点击、Esc、`aka:sheet-back` 监听）。未经完整回归，不要全局替换为 `MiuixBottomSheet` / `MiuixDialog`（自带 Teleport/动画生命周期，容易与现有 history 栈产生双重回退或残留遮罩）。

## 6. 控件、触控热区与可读性
- 开关统一用 `components/Switch.vue`（内部是官方 `MiuixSwitch`）。开关行必须支持**点击整行切换**：`<Row clickable @click="toggle...">`，并给 `Switch` 传 `:disabled`（读取 `S.busyKeys` 的 `cfg:<key>`）。`Switch.vue` 内部已用 `.switch-inner` `@click.stop` 阻止冒泡，点击开关本体不会触发两次。
- 订阅用量进度条使用官方 `MiuixProgressIndicator`，通过外层 inline `--m-color-primary` 覆盖实现高用量红/橙预警色。
- 其他按钮（`Btn.vue`）保留现有 `primary / soft / ghost / danger / white` 与 `sm / md / lg` 及 loading 态——miuix-vue 0.1.x 的 `MiuixButton` 只有 default/primary 且没有 loading/danger 变体，不要为「纯官方」硬换导致外观与功能退化。
- 图标小按钮视觉尺寸可以保持 30~38px，但必须通过 `::before` 伪元素或负 margin 把可点热区扩到约 `40~44px`；给按钮加新的伪元素前先确认没占用 `::before`。
- 文字颜色：浅色下次级文字用 `--text-2`（`#666c78`，白卡对比度 >5:1，页面底色上约 4.75:1），提示文字用 `--text-3`（`#7d8390`），**不要回退成 `#8a8f9a` / `#b4b8c2` 低对比灰**。

## 7. 交付前最低验收清单
1. `npm run build` 零报错。
2. 视口回归：
   - 手机竖屏 `430×932`（检查底部悬浮 Dock 不遮最后一项、页面无横向滚动 `scrollWidth <= innerWidth`）；
   - 平板 `1024×768`（左侧 Rail 显示、底部 Dock 隐藏、订阅双列）；
   - 手机横屏 `844×390`（左侧 Rail 底部「停止代理」「切换深色」可见且可点）。
3. 在浏览器 DevTools/Playwright 给 `<html>` 注入 `--safe-area-inset-top: 32px; --safe-area-inset-bottom: 24px`，确认顶栏标题下移 32px、Dock 上移 24px，且抽屉 footer 底部间距只加一次。
4. 深色 + 四种强调色切换：确认开关关闭态在深色下为深灰（非亮白），打开态颜色等于当前强调色；切换主题后已挂载的开关立即变色。
5. 抽屉返回栈：打开抽屉 → 执行浏览器 `goBack()`（模拟系统返回）→ 抽屉关闭且无残留 history 死循环；确认弹窗与抽屉嵌套时一次返回只关最上层。
6. 草稿保留：策略页输入关键字 → 切其他 Tab → 切回，输入内容仍在。
7. 真机验收由用户在 KernelSU 中完成；模拟器/PC 浏览器里运行的是 `isDemo` 演示数据，不能替代真机 root 通道与 TUN 启停验收。
