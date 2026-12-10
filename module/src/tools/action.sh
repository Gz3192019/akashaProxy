MODDIR=/data/adb/akashaProxy
. ${MODDIR}/clash.env
export PATH="${bin_path}:${PATH}"

running() {
    busybox pidof "${bin_name}" > /dev/null 2>&1
}

if running ; then
    echo "正在停止akashaProxy."
    "${MODDIR}/scripts/clash.service" -k
    "${MODDIR}/scripts/clash.iptables" -k
else
    echo "正在启动akashaProxy."
    "${MODDIR}/scripts/clash.service" -s
    "${MODDIR}/scripts/clash.iptables" -s
fi
