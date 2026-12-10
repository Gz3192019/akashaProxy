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

cp -f "${K}" "${P}/kernel/mihomo.cur" 2>/dev/null
mv -f "${T}" "${K}" 2>/dev/null || { echo "FAIL 覆盖内核失败"; rm -f "${T}"; exit 0; }
chown root:net_admin "${K}" 2>/dev/null
chmod 6755 "${K}"
V="$("${K}" -v 2>/dev/null | head -n 1)"
echo "OK 已回滚：${V}"
