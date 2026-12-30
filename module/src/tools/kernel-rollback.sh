#!/system/bin/sh
# 内核回滚：把 kernel/mihomo.bak 换回 kernel/mihomo
# 失败时绝不动现有内核。成功输出 OK <版本>，失败输出 FAIL <原因>
P="/data/adb/akashaProxy"
K="${P}/kernel/mihomo"
B="${P}/kernel/mihomo.bak"
T="${P}/kernel/tmp.rollback"

if [ ! -f "${B}" ]; then
    echo "FAIL 没有可回滚的内核（kernel/mihomo.bak 不存在）"
    exit 0
fi

cp -f "${B}" "${T}" 2>/dev/null || { echo "FAIL 复制 mihomo.bak 失败"; exit 0; }
chmod 755 "${T}" 2>/dev/null
if ! "${T}" -v >/dev/null 2>&1; then
    echo "FAIL mihomo.bak 无法运行，已取消回滚，现有内核未改动"
    rm -f "${T}"
    exit 0
fi

# 原逻辑把当前内核拷到无人使用的 mihomo.cur，导致再点一次回滚还是同一个旧内核、永远切不回新版。
# 改为互换：回滚成功后把换下来的当前内核成为新的 .bak，再次点击即可切回。
CUR_HOLD="${P}/kernel/.swap.$$"
cp -f "${K}" "${CUR_HOLD}" 2>/dev/null
mv -f "${T}" "${K}" 2>/dev/null || { echo "FAIL 覆盖内核失败"; rm -f "${T}" "${CUR_HOLD}"; exit 0; }
if [ -s "${CUR_HOLD}" ]; then
    mv -f "${CUR_HOLD}" "${B}" 2>/dev/null
fi
chown root:net_admin "${K}" 2>/dev/null
chmod 755 "${K}"
V="$("${K}" -v 2>/dev/null | head -n 1)"
echo "OK 已回滚：${V}"
