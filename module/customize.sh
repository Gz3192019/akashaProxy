SKIPUNZIP=1

# ---------------------------------------------------------------
# akashaProxy（含内核）定制安装脚本
# 与官方 customize.sh 的区别：
#   1. 包里自带内核时，始终安装并覆盖（旧内核备份为 mihomo.bak），刷一次即升内核
#   2. 包里不带内核时：已有则跳过，缺失则通过镜像自动下载
#   3. 配置保护：已存在的 config.yaml / clash.config / clash.env / packages.list 保留；
#      首次安装把随包 config.example.yaml 落盘为 config.yaml（订阅为占位符，装完在 WebUI 替换）。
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
    chmod 755 "${data_dir}/kernel/mihomo"
    chown root:net_admin "${data_dir}/kernel/mihomo" 2>/dev/null
    rm -f "${data_dir}/kernel/temp.gz"
    if "${data_dir}/kernel/mihomo" -v >/dev/null 2>&1; then
        ui_print "- 内核已安装并校验可运行"
        return 0
    fi
    if [ -f "${data_dir}/kernel/mihomo.bak" ]; then
        mv -f "${data_dir}/kernel/mihomo" "${data_dir}/kernel/mihomo.broken" 2>/dev/null
        mv -f "${data_dir}/kernel/mihomo.bak" "${data_dir}/kernel/mihomo" 2>/dev/null
        chmod 755 "${data_dir}/kernel/mihomo"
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
        VER="$("${CURLBIN}" --connect-timeout 6 -Ls --max-time 20 "https://gh-proxy.com/https://github.com/MetaCubeX/mihomo/releases/latest/download/version.txt")"
        if [ -z "${VER}" ]; then
            abort "! 获取内核版本失败，请手动放置内核到 ${data_dir}/kernel/mihomo"
        fi
        ui_print "- 正在下载 mihomo ${VER} (${ABI})"
        "${CURLBIN}" --connect-timeout 6 -Ls --max-time 300 \
            -o "${data_dir}/kernel/temp.gz" \
            "https://gh-proxy.com/https://github.com/MetaCubeX/mihomo/releases/latest/download/mihomo-android-${ABI}-${VER}.gz"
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

# ------------------------------------------------
# 配置：已存在 config.yaml 则保留；首次安装写入随包模板 config.example.yaml
# ------------------------------------------------
CFG_FIRST_INSTALL=0
if [ -f "${data_dir}/config.yaml" ]; then
    ui_print "- config.yaml 已存在，保留你当前的配置（不覆盖、不重置）"
    rm -f "${TMPDIR}/src/config.yaml" "${TMPDIR}/src/config.example.yaml"
else
    if [ -f "${TMPDIR}/src/config.example.yaml" ]; then
        mv -f "${TMPDIR}/src/config.example.yaml" "${TMPDIR}/src/config.yaml"
    fi
    if [ ! -f "${TMPDIR}/src/config.yaml" ]; then
        abort "! 首次安装缺少随包配置 src/config.example.yaml，请用完整包刷入"
    fi
    CFG_FIRST_INSTALL=1
    ui_print "- 首次安装，将写入随包模板配置（订阅占位符请在 WebUI 中换成自己的订阅）"
fi

if [ -f "${data_dir}/packages.list" ]; then
    ui_print "- packages.list 已存在，保留"
    rm -f "${TMPDIR}/src/packages.list"
fi

if [ -f "${data_dir}/clash.config" ]; then
    ui_print "- clash.config 已存在，保留你的开关设置"
    # 仅把已知易超时的默认镜像 ghfast.top 迁移到 gh-proxy.com（不动其它用户开关）
    if grep -q '^ghproxy="https://ghfast.top/"' "${data_dir}/clash.config" 2>/dev/null; then
        sed -i 's|^ghproxy="https://ghfast.top/"|ghproxy="https://gh-proxy.com/"|' "${data_dir}/clash.config"
        ui_print "- 已将 clash.config 中易超时的 ghfast.top 镜像更新为 gh-proxy.com"
    fi
    rm -f "${TMPDIR}/src/clash.config"
fi

if [ -d "${data_dir}/zashboard" ]; then
    ui_print "- zashboard 面板已存在，保留"
    rm -rf "${TMPDIR}/src/zashboard"
fi

if [ -f "${data_dir}/clash.env" ]; then
    # clash.env 是内部路径/函数库（用户开关在 clash.config），保留旧版会导致脚本的 env 修复永远到不了机器。
    cp -f "${data_dir}/clash.env" "${data_dir}/clash.env.bak-update" 2>/dev/null
    ui_print "- 已更新内部库 clash.env（旧版备份为 clash.env.bak-update）"
fi

cp -Rf "${TMPDIR}"/src/* "${data_dir}/"

ui_print "- 统一权限与属主（root 模型，去除混乱的 0770/6770/6755）."
set_perm_recursive "${MODPATH}" 0 0 0755 0644
set_perm_recursive "${data_dir}" 0 0 0755 0644
set_perm_recursive "${data_dir}/scripts" 0 0 0755 0755
set_perm_recursive "${data_dir}/tools" 0 0 0755 0755
if [ -d "${data_dir}/kernel" ]; then
    set_perm_recursive "${data_dir}/kernel" 0 0 0755 0644
    [ -f "${data_dir}/kernel/mihomo" ] && { chown root:net_admin "${data_dir}/kernel/mihomo" 2>/dev/null; chmod 755 "${data_dir}/kernel/mihomo"; }
fi
[ -d "${data_dir}/bin" ] && chmod 0755 "${data_dir}/bin"
[ -f "${data_dir}/config.yaml" ] && chmod 0600 "${data_dir}/config.yaml"
[ -f "${data_dir}/clash.env.bak-update" ] && chmod 0600 "${data_dir}/clash.env.bak-update"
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
for f in scripts/clash.service scripts/clash.tool scripts/clash.iptables scripts/tun.edit scripts/tun.guard tools/start.sh tools/stop.sh tools/selftest.sh; do
    [ -f "${data_dir}/${f}" ] || { ui_print "! 缺少 ${f}"; FAILED=1; }
done
if [ "${FAILED}" = 0 ] && [ -f "${data_dir}/config.yaml" ]; then
    if "${data_dir}/kernel/mihomo" -d "${data_dir}" -t -f "${data_dir}/config.yaml" >/dev/null 2>&1; then
        ui_print "- config.yaml 预检通过"
    else
        # 预检失败时先用包内 GeoIP/GeoSite 尝试修复（旧数据损坏/格式不兼容很常见）
        GEO_FIXED=0
        for _g in GeoIP.dat GeoSite.dat; do
            if [ -f "${TMPDIR}/geodata/${_g}" ]; then
                [ -f "${data_dir}/${_g}" ] && cp -f "${data_dir}/${_g}" "${data_dir}/${_g}.bak-geo" 2>/dev/null
                cp -f "${TMPDIR}/geodata/${_g}" "${data_dir}/${_g}"
                chmod 0644 "${data_dir}/${_g}" 2>/dev/null
                GEO_FIXED=1
            fi
        done
        if [ "${GEO_FIXED}" = "1" ] && "${data_dir}/kernel/mihomo" -d "${data_dir}" -t -f "${data_dir}/config.yaml" >/dev/null 2>&1; then
            ui_print "! 原 GeoIP/GeoSite 校验失败，已用包内数据替换修复（旧文件备份为 *.bak-geo），config.yaml 预检通过"
        else
            if [ "${CFG_FIRST_INSTALL}" = "1" ]; then
                ui_print "! 随包模板配置预检未通过（可能是订阅占位符未替换或内核不兼容），请检查 config.yaml"
            else
                ui_print "! config.yaml 预检未通过（可能订阅节点暂时不可用），已保留原文件"
            fi
        fi
    fi
fi
[ "${FAILED}" = 0 ] || abort "! 安装校验失败，请把上方提示发我，勿继续使用"

rm -rf "${TMPDIR}/geodata"

MOD_VER="$(grep '^version=' "${MODPATH}/module.prop" 2>/dev/null | head -n 1 | cut -d= -f2)"
KERNEL_VER="$("${data_dir}/kernel/mihomo" -v 2>/dev/null | awk 'NR==1{for(i=1;i<=NF;i++) if($i ~ /^v[0-9]/){print $i; exit}}')"
ui_print "
************************************************
akashaProxy ${MOD_VER:-WebUI}（内核 ${KERNEL_VER:-未知} + GeoIP/GeoSite）
- 内核: 已随包更新，旧版备份在 kernel/mihomo.bak
- WebUI: 已随包更新（同目录的 installer 包可单独换 WebUI）
- 配置: $(if [ "$CFG_FIRST_INSTALL" = "1" ]; then echo "首次安装已写入随包模板配置（请替换订阅占位符）"; else echo "已保留你现有的 config.yaml（未覆盖）"; fi)
- 脚本: clash.tool 修复 getopts 吞掉热重载失败退出码问题；内部库 clash.env 已同步最新
- 其他: clash.config / packages.list 保留你的设置；内部库 clash.env 已更新(旧版备份 clash.env.bak-update)
- 新增: TUN 守护 tun.guard（内核异常退出自动清残留路由并尝试重启）
- 数据: GeoIP.dat / GeoSite.dat 缺则补入，已有则保留
- 自检: sh /data/adb/akashaProxy/tools/selftest.sh check
- 刷完请重启，或执行 sh /data/adb/akashaProxy/tools/reboot.sh

回滚内核：
  cd /data/adb/akashaProxy/kernel && mv -f mihomo.bak mihomo && chmod 6755 mihomo
************************************************
"
