#!/system/bin/sh
# akashaProxy 自检脚本（随模块内置，v4.3）
# 用法：
#   sh tools/selftest.sh check   # 只读体检，不改任何状态（默认）
#   sh tools/selftest.sh cycle   # 停一次再启一次，验证 iptables/路由/进程有没有残留（会短暂断网）

P="/data/adb/akashaProxy"
M="/data/adb/modules/akashaProxy"
MODE="${1:-check}"

# bin_name 由 clash.config 定义（没有就默认 mihomo）
BIN_NAME="mihomo"
[ -r "$P/clash.config" ] && BIN_NAME="$(sed -n 's/^bin_name=["'"'"']\{0,1\}\([A-Za-z0-9_.-]*\).*/\1/p' "$P/clash.config" | head -n 1)"
[ -n "$BIN_NAME" ] || BIN_NAME="mihomo"

# curl 兜底：包里的 bin/curl 是可选件，没有就用系统自带
CURL="$P/bin/curl"
if [ ! -x "$CURL" ]; then
    CURL="$(command -v curl 2>/dev/null)"
fi

CFG_MODE="$(sed -n 's/^mode=["'"'"']\{0,1\}\([A-Za-z]*\).*/\1/p' "$P/clash.config" 2>/dev/null | head -n 1)"
[ -z "$CFG_MODE" ] && CFG_MODE="blacklist"
SECRET="$(grep -E '^secret:' "$P/config.yaml" 2>/dev/null | head -n 1 | sed 's/^secret:[[:space:]]*//; s/["'"'"']//g; s/#.*//; s/[[:space:]]*$//')"
SELF_TMP="$P/run/selftest.log"
mkdir -p "$P/run" 2>/dev/null
PASS=0
FAIL=0
WARN=0

ok()   { PASS=$((PASS+1)); echo "  [PASS] $1"; }
bad()  { FAIL=$((FAIL+1)); echo "  [FAIL] $1"; }
warn() { WARN=$((WARN+1)); echo "  [WARN] $1"; }
sec()  { echo ""; echo "== $1 =="; }

# ---------------------------------------------------------------
sec "1. 文件与二进制"
for f in config.yaml clash.config clash.env packages.list kernel/mihomo; do
    if [ -e "$P/$f" ]; then ok "$f 存在"; else bad "$f 缺失"; fi
done
for b in bin/yamlcli bin/curl; do
    if [ -x "$P/$b" ]; then ok "$b 可执行"; else bad "$b 缺失或不可执行"; fi
done

K="$P/kernel/${BIN_NAME}"
if [ -x "$K" ]; then
    V="$("$K" -v 2>/dev/null | head -n 1)"
    if [ -n "$V" ]; then ok "内核可运行：$V"; else bad "内核无法执行 -v"; fi
else
    bad "内核不可执行：$K"
fi

# ---------------------------------------------------------------
sec "2. 两套目录一致性（模块目录 vs 数据目录）"
if [ -d "$M/src/scripts" ]; then
    DIFF=0
    for f in "$M"/src/scripts/*; do
        [ -f "$f" ] || continue
        n="$(basename "$f")"
        if [ -f "$P/scripts/$n" ]; then
            a="$(busybox sha256sum "$f" 2>/dev/null | awk '{print $1}')"
            b="$(busybox sha256sum "$P/scripts/$n" 2>/dev/null | awk '{print $1}')"
            [ "$a" = "$b" ] || { DIFF=$((DIFF+1)); warn "不一致：$n"; }
        else
            warn "数据目录缺 $n"
        fi
    done
    for f in "$M"/src/tools/*; do
        [ -f "$f" ] || continue
        n="$(basename "$f")"
        if [ -f "$P/tools/$n" ]; then
            a="$(busybox sha256sum "$f" 2>/dev/null | awk '{print $1}')"
            b="$(busybox sha256sum "$P/tools/$n" 2>/dev/null | awk '{print $1}')"
            [ "$a" = "$b" ] || { DIFF=$((DIFF+1)); warn "不一致：tools/$n"; }
        fi
    done
    [ "$DIFF" = 0 ] && ok "模块目录与数据目录脚本一致"
else
   warn "找不到 $M/src/scripts，跳过一致性检查"
fi

# ---------------------------------------------------------------
sec "3. 配置语法"
if [ -f "$P/config.yaml" ]; then
    if "$K" -d "$P" -t -f "$P/config.yaml" >"$SELF_TMP" 2>&1; then
        ok "config.yaml 通过 mihomo -t"
    else
        bad "config.yaml 校验失败，错误见下："
        tail -n 6 "$SELF_TMP" | sed 's/^/        /'
    fi
fi

# ---------------------------------------------------------------
sec "4. 运行状态"
PID="$(busybox pidof "${BIN_NAME}" 2>/dev/null | awk '{print $1}')"
if [ -n "$PID" ]; then
    ok "进程在跑，PID=$PID"
    EXE="$(realpath "/proc/$PID/exe" 2>/dev/null)"
    case "$EXE" in
        *akashaProxy*|*mihomo*) ok "进程镜像：$EXE" ;;
        *) warn "进程镜像异常：$EXE" ;;
    esac
    PORT="$(grep -E '^external-controller' "$P/config.yaml" 2>/dev/null | head -n 1 | sed 's/#.*//; s/.*://' | tr -dc '0-9')"
    [ -z "$PORT" ] && PORT=9090
    if [ -n "$CURL" ] && [ -x "$CURL" ]; then
        if [ -n "$SECRET" ]; then
            CODE="$("$CURL" -s -o /dev/null -w '%{http_code}' --max-time 4 -H "Authorization: Bearer $SECRET" "http://127.0.0.1:$PORT/version" 2>/dev/null)"
        else
            CODE="$("$CURL" -s -o /dev/null -w '%{http_code}' --max-time 4 "http://127.0.0.1:$PORT/version" 2>/dev/null)"
        fi
        case "$CODE" in
            200) ok "控制面板 $PORT 正常（免密）" ;;
            401) bad "控制面板返回 401：config.yaml 的 secret 与运行中内核不一致，WebUI 和 API 会全部鉴权失败" ;;
            000|"") bad "控制面板 $PORT 无响应" ;;
            *) warn "控制面板 $PORT 返回 $CODE" ;;
        esac
    else
        warn "找不到 curl，跳过控制面板端口检查"
    fi
else
    warn "进程未运行（后续启停检查需要先启动）"
fi

# ---------------------------------------------------------------
sec "5. 规则残留与接管方式"
TUN_ENABLE="$(grep -A20 '^tun:' "$P/config.yaml" 2>/dev/null | grep -m1 'enable:' | awk '{print $2}')"
AUTO_ROUTE="$(grep -A20 '^tun:' "$P/config.yaml" 2>/dev/null | grep -m1 'auto-route:' | awk '{print $2}')"
AUTO_REDIR="$(grep -A20 '^tun:' "$P/config.yaml" 2>/dev/null | grep -m1 'auto-redirect:' | awk '{print $2}')"
TUN_DEV="$(grep -A30 '^tun:' "$P/config.yaml" 2>/dev/null | grep -m1 'device:' | awk '{print $2}')"
[ -z "$TUN_DEV" ] && TUN_DEV="Meta"
echo "    TUN=$TUN_ENABLE auto-route=$AUTO_ROUTE auto-redirect=$AUTO_REDIR 设备=$TUN_DEV"

CNT_MANGLE="$(iptables -t mangle -S 2>/dev/null | grep -c 'KERNEL_PRE\|KERNEL_OUT' || true)"
CNT_NAT="$(iptables -t nat -S 2>/dev/null | grep -c 'KERNEL_PRE\|KERNEL_OUT\|DNS_KERNEL_PRE' || true)"
JUMP_PRE="$(iptables -t mangle -S PREROUTING 2>/dev/null | grep -c -- '-j KERNEL_PRE' || true)"
FWD="$(iptables -S FORWARD 2>/dev/null | grep -c "$TUN_DEV" || true)"
echo "    mangle 相关 $CNT_MANGLE 条 / nat 相关 $CNT_NAT 条 / PREROUTING 跳转 $JUMP_PRE 条 / FORWARD($TUN_DEV) $FWD 条"
[ "${JUMP_PRE:-0}" -le 1 ] && ok "PREROUTING 跳转未重复" || bad "PREROUTING 跳转重复 $JUMP_PRE 条"

if [ -n "$PID" ]; then
    if [ "${CFG_MODE}" = "socks" ]; then
        [ "${CNT_MANGLE:-0}" = 0 ] && ok "socks 模式：不劫持流量，mangle 为 0 正确" || warn "socks 模式却有 mangle 规则"
    elif [ "$TUN_ENABLE" = "true" ] && [ "$AUTO_ROUTE" = "true" ]; then
        # 核心自己接管路由，模块只放行 FORWARD，不需要 mangle/nat
        [ "${CNT_MANGLE:-0}" = 0 ] && ok "TUN + auto-route：由核心接管，mangle 为 0 属预期" || warn "TUN+auto-route 下出现 mangle 规则，可能残留"
        if [ "${FWD:-0}" -gt 2 ]; then
            warn "FORWARD 放行规则偏多/疑似堆叠重复（$FWD 条），停止再启动一次可去重"
        elif [ "${FWD:-0}" -ge 1 ]; then
            ok "FORWARD 放行规则存在（$FWD 条）"
        else
            warn "FORWARD 无放行规则，回程流量可能被丢"
        fi
    elif [ "$TUN_ENABLE" = "true" ] && [ "$AUTO_ROUTE" != "true" ]; then
        [ "${CNT_MANGLE:-0}" -gt 0 ] && ok "TUN + 模块接管：mangle 规则存在（$CNT_MANGLE 条）" || bad "TUN 模式但 mangle 无规则，流量不会进内核"
    else
        if [ "${CNT_MANGLE:-0}" -gt 0 ] || [ "${CNT_NAT:-0}" -gt 0 ]; then
            ok "TProxy/Redirect 模式：规则存在（mangle $CNT_MANGLE / nat $CNT_NAT）"
        else
            bad "非 TUN 模式但没有任何劫持规则"
        fi
    fi
fi
RULE_MARK="$(ip rule 2>/dev/null | grep -c '2025' || true)"
echo "    fwmark 2025 路由规则 $RULE_MARK 条"

# ---------------------------------------------------------------
sec "6. 权限与定时任务"
for f in config.yaml packages.list clash.config; do
    [ -f "$P/$f" ] && echo "    $(busybox stat -c '%a %U:%G' "$P/$f" 2>/dev/null)  $f"
done
if [ -f "$P/run/root" ]; then
    N="$(grep -c . "$P/run/root" 2>/dev/null)"
    echo "    当前 cron 条目 $N 条："
    sed 's/^/      /' "$P/run/root"
    [ "${N:-0}" -le 3 ] && ok "cron 条目数量正常" || warn "cron 条目偏多，可能有重复"
fi

# ---------------------------------------------------------------
if [ "$MODE" = "cycle" ]; then
    sec "7. 启停循环（会短暂断网）"
    echo "    停止中…"
    sh "$P/tools/stop.sh" >/dev/null 2>&1
    sleep 8
    if [ -n "$(busybox pidof "${BIN_NAME}" 2>/dev/null)" ]; then
        bad "停止 8 秒后进程仍在"
    else
        ok "进程已退出"
    fi
    LEFT="$(iptables -t mangle -S 2>/dev/null | grep -c 'KERNEL_PRE\|KERNEL_OUT' || true)"
    [ "${LEFT:-0}" = 0 ] && ok "mangle 规则已清空" || bad "mangle 残留 $LEFT 条"
    LEFT_N="$(iptables -t nat -S 2>/dev/null | grep -c 'KERNEL_PRE\|KERNEL_OUT\|DNS_KERNEL_PRE' || true)"
    [ "${LEFT_N:-0}" = 0 ] && ok "nat 规则已清空" || bad "nat 残留 $LEFT_N 条"
    LEFT_M="$(ip rule 2>/dev/null | grep -c '2025' || true)"
    [ "${LEFT_M:-0}" = 0 ] && ok "路由规则已清空" || bad "路由残留 $LEFT_M 条"

    echo "    启动中…"
    sh "$P/tools/start.sh" >/dev/null 2>&1
    sleep 5
    if [ -n "$(busybox pidof "${BIN_NAME}" 2>/dev/null)" ]; then
        ok "重新启动成功"
        if [ -n "$CURL" ] && [ -x "$CURL" ]; then
            CODE2="$("$CURL" -s -o /dev/null -w '%{http_code}' --max-time 8 https://cp.cloudflare.com/generate_204 2>/dev/null)"
            [ "$CODE2" = "204" ] && ok "出口连通（204）" || warn "出口不通（$CODE2），可能是节点问题而非脚本问题"
        else
            warn "找不到 curl，跳过出口连通检查"
        fi
    else
        bad "重新启动失败，看 $P/run/run.logs 尾部"
        tail -n 10 "$P/run/run.logs" 2>/dev/null | sed 's/^/        /'
    fi
fi

# ---------------------------------------------------------------
echo ""
sec "出口与 DNS 实测（check 模式同样执行）"
if [ -n "$PID" ] && [ -n "$CURL" ] && [ -x "$CURL" ]; then
    ECODE="$("$CURL" -s -o /dev/null -w '%{http_code}' --max-time 8 https://cp.cloudflare.com/generate_204 2>/dev/null)"
    [ "$ECODE" = "204" ] && ok "HTTPS 出口连通（204）" || warn "HTTPS 出口未返回 204（$ECODE），检查节点或规则"
    GC="$("$CURL" -s -o /dev/null -w '%{http_code}' --max-time 6 https://www.baidu.com 2>/dev/null)"
    case "$GC" in 2*|3*) ok "域名解析与 HTTPS 请求正常（百度 $GC）" ;; *) warn "域名访问异常（$GC），检查 DNS 与直连线路" ;; esac
fi

echo "== 结果 == PASS=$PASS FAIL=$FAIL WARN=$WARN"
if [ "$FAIL" != 0 ]; then
    echo "有 $FAIL 项未通过，请把上面 [FAIL] 行发我。"
else
    echo "没有硬性失败。WARN 项建议看一眼，但不一定影响使用。"
fi
rm -f "$SELF_TMP" 2>/dev/null
exit "$FAIL"
