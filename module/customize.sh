SKIPUNZIP=1

# ---------------------------------------------------------------
# akashaProxy（含内核）定制安装脚本
# 与官方 customize.sh 的区别：
#   1. 包里自带内核时，始终安装并覆盖（旧内核备份为 mihomo.bak），刷一次即升内核
#   2. 包里不带内核时：已有则跳过，缺失则通过镜像自动下载
#   3. 已存在的 config.yaml / clash.config / clash.env / packages.list 一律保留，
#      不做 version 整型比较（旧逻辑在 version 缺失或位数溢出时会覆盖用户配置）
#   4. 包内自带 GeoIP.dat / GeoSite.dat，仅在数据目录缺失时补入，缺网也能首启
#   5. 安装收尾做原子校验：内核可运行、配置 -t 通过、yamlcli 可执行；
#      内核校验失败自动还原 mihomo.bak，不留半装状态
# ---------------------------------------------------------------

system_gid="1000"
system_uid="1000"
data_dir="/data/adb/akashaProxy"

[ -d "/data/adb/modules/Clash_For_Magisk" ] && rm -rf /data/adb/modules/Clash_For_Magisk

[ -d "${data_dir}" ] || mkdir -p "${data_dir}"
[ -d "${data_dir}/run" ] || mkdir -p "${data_dir}/run"
[ -d "${data_dir}/kernel" ] || mkdir -p "${data_dir}/kernel"
[ -d "${data_dir}/clashkernel" ] && rm -rf "${data_dir}/clashkernel"
[ -d "${data_dir}/module" ] && rm -rf "${data_dir}/module"

unzip -o "${ZIPFILE}" 'src/*' -d "${TMPDIR}" 2>/dev/null
unzip -o "${ZIPFILE}" 'bin/*' -d "${TMPDIR}" 2>/dev/null
unzip -o "${ZIPFILE}" 'geodata/*' -d "${TMPDIR}" 2>/dev/null
unzip -o "${ZIPFILE}" -x 'META-INF/*' 'geodata/*' -d "${MODPATH}" >/dev/null

# ------------------------------------------------
# 内核
# ------------------------------------------------
case "$(getprop ro.product.cpu.abi)" in
    "arm64-v8a")   ABI="arm64-v8" ;;
    "armeabi-v7a") ABI="armv7" ;;
    "x86")         ABI="386" ;;
    "x86_64")      ABI="amd64" ;;
    *)             ABI="arm64-v8" ;;
esac

CURLBIN="$(command -v curl)"
[ -z "${CURLBIN}" ] && CURLBIN="${TMPDIR}/src/bin/curl"

install_kernel() {
    gz="$1"
    ui_print "- 正在解压内核"
    [ "${gz}" = "${data_dir}/kernel/temp.gz" ] || cp -f "${gz}" "${data_dir}/kernel/temp.gz"
    if busybox gunzip -f "${data_dir}/kernel/temp.gz" 2>/dev/null; then
        :
    else
        gzip -d -f "${data_dir}/kernel/temp.gz"
    fi
    if [ ! -f "${data_dir}/kernel/temp" ]; then
        rm -f "${data_dir}/kernel/temp.gz"
        ui_print "! 内核解压失败，保留原内核"
        return 1
    fi
    if [ -f "${data_dir}/kernel/mihomo" ]; then
        cp -f "${data_dir}/kernel/mihomo" "${data_dir}/kernel/mihomo.bak"
        ui_print "- 旧内核已备份为 mihomo.bak"
    fi
    mv -f "${data_dir}/kernel/temp" "${data_dir}/kernel/mihomo"
    chmod 6755 "${data_dir}/kernel/mihomo"
    chown ${system_uid}:${system_gid} "${data_dir}/kernel/mihomo" 2>/dev/null
    rm -f "${data_dir}/kernel/temp.gz"
    if "${data_dir}/kernel/mihomo" -v >/dev/null 2>&1; then
        ui_print "- 内核已安装并校验可运行"
        return 0
    fi
    if [ -f "${data_dir}/kernel/mihomo.bak" ]; then
        mv -f "${data_dir}/kernel/mihomo" "${data_dir}/kernel/mihomo.broken" 2>/dev/null
        mv -f "${data_dir}/kernel/mihomo.bak" "${data_dir}/kernel/mihomo" 2>/dev/null
        chmod 6755 "${data_dir}/kernel/mihomo"
        ui_print "! 新内核无法运行，已还原旧内核（坏文件保留为 mihomo.broken）"
        return 0
    fi
    ui_print "! 内核无法运行，且没有可还原的备份"
    return 1
}

if [ -f "${TMPDIR}/bin/mihomo-android-${ABI}.gz" ]; then
    install_kernel "${TMPDIR}/bin/mihomo-android-${ABI}.gz"
else
    if [ -f "${data_dir}/kernel/mihomo" ]; then
        ui_print "- 包内无内核，检测到已有 ${ABI} 内核，跳过"
    else
        VER="$("${CURLBIN}" --connect-timeout 6 -Ls --max-time 20 "https://ghfast.top/https://github.com/MetaCubeX/mihomo/releases/latest/download/version.txt")"
        if [ -z "${VER}" ]; then
            abort "! 获取内核版本失败，请手动放置内核到 ${data_dir}/kernel/mihomo"
        fi
        ui_print "- 正在下载 mihomo ${VER} (${ABI})"
        "${CURLBIN}" --connect-timeout 6 -Ls --max-time 300 \
            -o "${data_dir}/kernel/temp.gz" \
            "https://ghfast.top/https://github.com/MetaCubeX/mihomo/releases/latest/download/mihomo-android-${ABI}-${VER}.gz"
        install_kernel "${data_dir}/kernel/temp.gz"
    fi
fi

# ------------------------------------------------
# GeoIP / GeoSite：缺才补，已有则保留（可能比包内更新）
# ------------------------------------------------
for g in GeoIP.dat GeoSite.dat; do
    if [ -f "${data_dir}/${g}" ]; then
        ui_print "- ${g} 已存在，保留"
    elif [ -f "${TMPDIR}/geodata/${g}" ]; then
        cp -f "${TMPDIR}/geodata/${g}" "${data_dir}/${g}"
        ui_print "- ${g} 已随包补入"
    else
        ui_print "! 包内缺少 ${g}，首次启动将联网下载"
    fi
done
rm -rf "${TMPDIR}/geodata"

# ------------------------------------------------
# 配置保护：这些文件存在就绝不覆盖
# ------------------------------------------------
if [ -f "${data_dir}/config.yaml" ]; then
    ui_print "- config.yaml 已存在，保留"
    rm -f "${TMPDIR}/src/config.example.yaml"
else
    mv -f "${TMPDIR}/src/config.example.yaml" "${TMPDIR}/src/config.yaml"
fi

if [ -f "${data_dir}/packages.list" ]; then
    ui_print "- packages.list 已存在，保留"
    rm -f "${TMPDIR}/src/packages.list"
fi

if [ -f "${data_dir}/clash.config" ]; then
    ui_print "- clash.config 已存在，保留（不做版本号比较）"
    rm -f "${TMPDIR}/src/clash.config"
fi

if [ -d "${data_dir}/zashboard" ]; then
    ui_print "- zashboard 面板已存在，保留"
    rm -rf "${TMPDIR}/src/zashboard"
fi

if [ -f "${data_dir}/clash.env" ]; then
    ui_print "- clash.env 已存在，保留"
    rm -f "${TMPDIR}/src/clash.env"
fi

cp -Rf "${TMPDIR}"/src/* "${data_dir}/"

ui_print "- 开始设置权限."
set_perm_recursive "${MODPATH}" 0 0 0770 0770
set_perm_recursive "${data_dir}" ${system_uid} ${system_gid} 0770 0770
set_perm_recursive "${data_dir}/scripts" ${system_uid} ${system_gid} 0770 0770
set_perm_recursive "${data_dir}/tools" ${system_uid} ${system_gid} 0770 0770
[ -d "${data_dir}/kernel" ] && set_perm_recursive "${data_dir}/kernel" ${system_uid} ${system_gid} 6770 6770
[ -f "${data_dir}/kernel/mihomo" ] && set_perm "${data_dir}/kernel/mihomo" ${system_uid} ${system_gid} 6770
[ -f "${data_dir}/clash.config" ] && set_perm "${data_dir}/clash.config" ${system_uid} ${system_gid} 0770
[ -f "${data_dir}/packages.list" ] && set_perm "${data_dir}/packages.list" ${system_uid} ${system_gid} 0770
for b in "${data_dir}"/bin/*; do
    [ -f "${b}" ] && chmod 755 "${b}"
done

# ------------------------------------------------
# 安装收尾校验
# ------------------------------------------------
FAILED=0
[ -x "${data_dir}/kernel/mihomo" ] || { ui_print "! 内核不存在"; FAILED=1; }
"${data_dir}/kernel/mihomo" -v >/dev/null 2>&1 || { ui_print "! 内核无法运行"; FAILED=1; }
[ -x "${data_dir}/bin/yamlcli" ] || { ui_print "! yamlcli 不可执行"; FAILED=1; }
for f in scripts/clash.service scripts/clash.tool scripts/clash.iptables scripts/tun.edit tools/start.sh tools/stop.sh tools/selftest.sh; do
    [ -f "${data_dir}/${f}" ] || { ui_print "! 缺少 ${f}"; FAILED=1; }
done
if [ "${FAILED}" = 0 ] && [ -f "${data_dir}/config.yaml" ]; then
    if "${data_dir}/kernel/mihomo" -d "${data_dir}" -t -f "${data_dir}/config.yaml" >/dev/null 2>&1; then
        ui_print "- config.yaml 预检通过"
    else
        ui_print "! config.yaml 预检未通过（可能是订阅节点失效），已保留原文件"
        ui_print "! 刷完后可在 WebUI 里修正，不影响模块安装"
    fi
fi
[ "${FAILED}" = 0 ] || abort "! 安装校验失败，请把上方提示发我，勿继续使用"

MOD_VER="$(grep '^version=' "${MODPATH}/module.prop" 2>/dev/null | head -n 1 | cut -d= -f2)"
KERNEL_VER="$("${data_dir}/kernel/mihomo" -v 2>/dev/null | awk 'NR==1{for(i=1;i<=NF;i++) if($i ~ /^v[0-9]/){print $i; exit}}')"
ui_print "
************************************************
akashaProxy ${MOD_VER:-WebUI}（内核 ${KERNEL_VER:-未知} + GeoIP/GeoSite）
- 内核: 已随包更新，旧版备份在 kernel/mihomo.bak
- WebUI: 已随包更新（同目录的 installer 包可单独换 WebUI）
- 配置: config.yaml / clash.config / clash.env / packages.list 保持原样
- 数据: GeoIP.dat / GeoSite.dat 缺则补入，已有则保留
- 自检: sh /data/adb/akashaProxy/tools/selftest.sh check
- 刷完请重启，或执行 sh /data/adb/akashaProxy/tools/reboot.sh

回滚内核：
  cd /data/adb/akashaProxy/kernel && mv -f mihomo.bak mihomo && chmod 6755 mihomo
************************************************
"
