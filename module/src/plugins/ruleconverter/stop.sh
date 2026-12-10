[ -z "$version" ] && . /data/adb/akashaProxy/clash.config

pid=$(busybox pidof ruleconverter)
if [ -n "${pid}" ]; then
    kill -15 ${pid}
fi
