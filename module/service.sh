#!/system/bin/sh
MODDIR=${0%/*}
data_dir="/data/adb/akashaProxy"

until [ "$(getprop sys.boot_completed)" = "1" ]; do
    sleep 2
done

# sdcard 挂载异常时不无限等：最多等 60 秒，继续往下走（crond/内核启动不依赖 sdcard）
_sd=0
until [ -d "/sdcard/Android" ] || [ "${_sd}" -ge 30 ]; do
    sleep 2
    _sd=$((_sd + 1))
done
unset _sd

. ${data_dir}/clash.config

if [ ! -d ${data_dir}/run ]; then
    mkdir -p ${data_dir}/run
fi
if ! pgrep -f "crond -c ${data_dir}/run" >/dev/null 2>&1; then
    crond -c ${data_dir}/run
fi

if [ "${compatible_dashboard}" = "true" ] ; then
    [ -L /data/clash ] || ln -s /data/adb/akashaProxy /data/clash
fi

# 等网络就绪再起内核：开机初期 DNS/订阅拉取会全失败
# 最多等 20 秒，等不到也照样启动（不阻塞开机）
if [ "${self_start}" = "true" ] ; then
    i=0
    while [ "${i}" -lt 20 ]; do
        if ip route 2>/dev/null | grep -q default; then
            if busybox ping -c 1 -W 1 223.5.5.5 >/dev/null 2>&1 || \
               busybox ping -c 1 -W 1 114.114.114.114 >/dev/null 2>&1; then
                break
            fi
        fi
        sleep 1
        i=$((i + 1))
    done

    # 不再整体重定向到 run.logs：log() 内部已写 run.logs 并输出 stdout，重定向会导致启动日志双份
    (
        "${data_dir}/scripts/clash.service" -s && "${data_dir}/scripts/clash.iptables" -s
    ) >/dev/null 2>&1 &
fi
