#!/system/bin/sh
[ -z "$version" ] && . /data/adb/akashaProxy/clash.config

monitor_local_ipv4() {

    change=false

    wifistatus=$(dumpsys connectivity | grep "WIFI" | grep "state:" | awk -F ", " '{print $2}' | awk -F "=" '{print $2}' 2>&1)

    if [ ! -z "${wifistatus}" ]; then
        if test ! "${wifistatus}" = "$(cat ${run_path}/lastwifi 2>/dev/null)"; then
            change=true
            echo "${wifistatus}" >${run_path}/lastwifi
        elif [ "$(ip route get 1.2.3.4 2>/dev/null | awk '{print $5}')" != "wlan0" ]; then
            change=true
            echo "${wifistatus}" >${run_path}/lastwifi
        fi
    else
        echo "" >${run_path}/lastwifi
    fi
    
    mobilestatus="$(settings get global mobile_data 2>/dev/null)"
    mobilestatus1="$(settings get global mobile_data1 2>/dev/null)"
    if [ "${mobilestatus}" = "1" ] || [ "${mobilestatus1}" = "1" ]; then
        if [ ! "${mobilestatus}" = "$(cat ${run_path}/lastmobile 2>/dev/null)" ]; then
            change=true
            echo "${mobilestatus}" >${run_path}/lastmobile
        fi
    fi

    if [ "${change}" = "true" ]; then

        local_ipv4=$(ip a | awk '$1~/inet$/{print $2}')
        local_ipv6=$(ip -6 a | awk '$1~/inet6$/{print $2}')
        rules_ipv4=$(iptables_wait -t mangle -nvL FILTER_LOCAL_IP 2>/dev/null | grep "ACCEPT" | awk '{print $9}' 2>&1)
        rules_ipv6=$(ip6tables -w 100 -t mangle -nvL FILTER_LOCAL_IP | grep "ACCEPT" | awk '{print $8}' 2>&1)

        for rules_subnet in ${rules_ipv4}; do
            [ -n "${rules_subnet}" ] || continue
            iptables_wait -t mangle -D FILTER_LOCAL_IP -d ${rules_subnet} -j ACCEPT
        done

        for subnet in ${local_ipv4}; do
            [ -n "${subnet}" ] || continue
            if ! (iptables_wait -t mangle -C FILTER_LOCAL_IP -d ${subnet} -j ACCEPT >/dev/null 2>&1); then
                iptables_wait -t mangle -I FILTER_LOCAL_IP -d ${subnet} -j ACCEPT
            fi
        done

        for rules_subnet6 in ${rules_ipv6}; do
            [ -n "${rules_subnet6}" ] || continue
            ip6tables -w 100 -t mangle -D FILTER_LOCAL_IP -d ${rules_subnet6} -j ACCEPT
        done

        for subnet6 in ${local_ipv6}; do
            [ -n "${subnet6}" ] || continue
            if ! (ip6tables -w 100 -t mangle -C FILTER_LOCAL_IP -d ${subnet6} -j ACCEPT >/dev/null 2>&1); then
                ip6tables -w 100 -t mangle -I FILTER_LOCAL_IP -d ${subnet6} -j ACCEPT
            fi
        done
    fi

    unset local_ipv4
    unset rules_ipv4
    unset local_ipv6
    unset rules_ipv6
    unset wifistatus
    unset mobilestatus
    unset change
}

restart() {
    ${scripts_dir}/clash.service -k && ${scripts_dir}/clash.iptables -k
    ${scripts_dir}/clash.service -s && ${scripts_dir}/clash.iptables -s
    if [ "$?" = "0" ]; then
        log "info: 内核成功重启."
    else
        ${scripts_dir}/clash.service -k && ${scripts_dir}/clash.iptables -k
        log "err: 内核重启失败."
        exit 1
    fi
}

keep_dns() {
    [ -n "${static_dns}" ] || return 0

    local_dns=$(getprop net.dns1)

    # 修复：Android 8+ 使用 netd 按网络下发 DNS，批量改写 net.dnsN 无效且会污染全局属性。
    # TUN/TProxy 的 DNS 已由内核 DNS 模块与 nat 重定向接管，此处不再覆盖系统 net.dns*。

    if [ "$(sysctl -n net.ipv4.ip_forward 2>/dev/null)" != "1" ]; then
        sysctl -w net.ipv4.ip_forward=1
    fi

    unset local_dns
}

ensure_abi() {
    if [ -n "${ABI}" ]; then
        return 0
    fi
    case "$(getprop ro.product.cpu.abi)" in
        arm64*)   ABI="arm64-v8" ;;
        armeabi*) ABI="armv7" ;;
        x86_64)   ABI="amd64" ;;
        x86)      ABI="386" ;;
        *)        ABI="arm64-v8" ;;
    esac
}

upgrade() {
    ensure_abi
    remote_mihomo_ver="$1"
    specific_mihomo_filename="mihomo-android-${ABI}-${remote_mihomo_ver}"
    log "正在下载 ${bin_name} 内核 ${remote_mihomo_ver} (${ABI})..."
    mkdir -p "${data_dir}/kernel/temp"
    gz="${data_dir}/kernel/temp/mihomo.gz"
    rm -f "${gz}"
    if [ "${alpha}" = "true" ]; then
        rel="Prerelease-Alpha"
        url1="${ghproxy}https://github.com/MetaCubeX/mihomo/releases/download/${rel}/${specific_mihomo_filename}.gz"
    else
        url1="${ghproxy}https://github.com/MetaCubeX/mihomo/releases/latest/download/${specific_mihomo_filename}.gz"
    fi
    if [ "${alpha}" = "true" ]; then
        url2="https://gh-proxy.com/https://github.com/MetaCubeX/mihomo/releases/download/${rel}/${specific_mihomo_filename}.gz"
        url3="https://github.com/MetaCubeX/mihomo/releases/download/${rel}/${specific_mihomo_filename}.gz"
    else
        url2="https://gh-proxy.com/https://github.com/MetaCubeX/mihomo/releases/latest/download/${specific_mihomo_filename}.gz"
        url3="https://github.com/MetaCubeX/mihomo/releases/latest/download/${specific_mihomo_filename}.gz"
    fi
    got=""
    for u in "${url1}" "${url2}" "${url3}" ; do
        curl --connect-timeout 8 -fLs --max-time 300 -o "${gz}" "${u}"
        [ -s "${gz}" ] || continue
        size="$(wc -c < "${gz}" | tr -d ' ')"
        [ "${size}" -gt 3000000 ] || continue
        ( busybox gunzip -f "${gz}" 2>/dev/null || gzip -d -f "${gz}" 2>/dev/null )
        [ -f "${data_dir}/kernel/temp/mihomo" ] || continue
        got="${u}"
        break
    done
    if [ -z "${got}" ] || [ ! -f "${data_dir}/kernel/temp/mihomo" ]; then
        rm -rf "${data_dir}/kernel/temp"
        log "err: 更新失败, 请自行前往 GitHub 项目地址下载 → https://github.com/MetaCubeX/mihomo/releases"
        return 1
    fi
    chmod 755 "${data_dir}/kernel/temp/mihomo"
    if ! "${data_dir}/kernel/temp/mihomo" -v > /dev/null 2>&1 ; then
        rm -rf "${data_dir}/kernel/temp"
        log "err: 下载的内核无法运行, 已放弃替换"
        return 1
    fi
    [ -f "${kernel_bin}" ] && cp -f "${kernel_bin}" "${kernel_bin}.bak"
    mv -f "${data_dir}/kernel/temp/mihomo" "${kernel_bin}" || {
        rm -rf "${data_dir}/kernel/temp"
        log "err: 覆盖内核失败"
        return 1
    }
    chown root:net_admin "${kernel_bin}" 2>/dev/null
    chmod 755 "${kernel_bin}"
    rm -rf "${data_dir}/kernel/temp"
    log "info: 更新完成, 旧内核备份为 ${bin_name}.bak"
    return 0
}

check_mihomo_ver() {
    ensure_abi
    _rel_path="releases/latest/download/version.txt"
    [ "${alpha}" = "true" ] && _rel_path="releases/download/Prerelease-Alpha/version.txt"
    remote_mihomo_ver=""
    for _vp in "https://gh-proxy.com/" "${ghproxy}" "" ; do
        [ -z "${_vp}" ] && [ "${ghproxy}" != "" ] || true
        _cand=$(curl --connect-timeout 6 -fLs --max-time 20 "${_vp}https://github.com/MetaCubeX/mihomo/${_rel_path}" 2>/dev/null | head -n 1 | tr -d '\r\n ')
        if printf '%s' "${_cand}" | grep -qE '^v[0-9]+\.[0-9]+\.[0-9]+([A-Za-z0-9.-]+)?$'; then
            remote_mihomo_ver="${_cand}"
            break
        fi
        log "warn: 从 ${_vp:-直连} 获取版本号格式无效或失败：${_cand}"
    done
    if [ -z "${remote_mihomo_ver}" ];then
        unset remote_mihomo_ver
        log "err: 获取最新版本号失败（所有镜像与直连均不可用）"
        return 1
    fi

    if [ -f ${kernel_bin} ];then
        # 保留 alpha 等完整后缀，避免 v1.19.23-alpha 被截成 v1.19.23 导致每次检查都误判更新
        local_mihomo_ver=$("${kernel_bin}" -v 2>/dev/null | head -n 1 | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+([A-Za-z0-9.-]+)?' | head -n 1)
    else
        local_mihomo_ver=""
    fi

    if [ "${remote_mihomo_ver}" = "${local_mihomo_ver}" ];then
        log "info: 当前为最新版: ${local_mihomo_ver}"
        unset local_mihomo_ver
        return 1
    elif [ -z "${local_mihomo_ver}" ];then
        log "err: 获取本地版本失败, 最新版为: ${remote_mihomo_ver}"
        if upgrade "${remote_mihomo_ver}" ; then
            flag=true
        fi
        unset local_mihomo_ver
        [ "${flag}" = "true" ] && return 0
        return 1
    else
        log "info: 本地版本为: ${local_mihomo_ver}, 最新版为: ${remote_mihomo_ver}"
        if upgrade "${remote_mihomo_ver}" ; then
            flag=true
        fi
    fi

    unset local_mihomo_ver
    [ "${flag}" = "true" ] && return 0
    return 1
}

update_file() {
    file="$1"
    file_temp="${file}.temp"
    update_url="$2"

    curl --connect-timeout 8 -L -f ${update_url} -o ${file_temp}

    if [ -f "${file_temp}" ] && [ "$(wc -c < "${file_temp}" | tr -d ' ')" -gt 100000 ]; then
        mv -f ${file_temp} ${file}
        log "info: ${file}更新成功."
    else
        rm -rf ${file_temp}
        log "warn: ${file}更新失败"
        return 1
    fi
}

find_packages_uid() {
    rm -f "${appuid_file}"
    : > "${appuid_file}"
    local _mode="${mode}"
    local _raw=""
    [ "${_mode}" = "global" ] && _mode="blacklist"

    if [ "${proxyGoogle}" = "true" ] && [ "${_mode}" != "whitelist" ]; then
        # 原逻辑这里 exit 1 导致 appuid_file 为空，白名单分流直接失效；改为告警后仅按 packages.list 处理
        log "warn: proxyGoogle 仅在 whitelist 模式下生效，本次忽略 Google.dat"
    fi

    if [ "${proxyGoogle}" = "true" ] && [ "${_mode}" = "whitelist" ] && [ -f "${run_path}/Google.dat" ]; then
        _raw=$(cat "${filter_packages_file}" "${run_path}/Google.dat" 2>/dev/null)
    else
        _raw=$(cat "${filter_packages_file}" 2>/dev/null)
    fi

    local package hd_prefix pkg uid real_uid
    for package in ${_raw}; do
        case "${package}" in
            ""|\#*) continue ;;
            *">"*)
                hd_prefix="${package%%>*}"
                pkg="${package#*>}"
                case "${hd_prefix}" in
                    ""|*[!0-9]*) log "warn: 多用户格式非法 ${package}（应如 10>com.xxx）"; continue ;;
                esac
                ;;
            *)
                hd_prefix=""
                pkg="${package}"
                ;;
        esac

        # 纯数字视为已写明的 UID（或 UID 列表），不再去查包名
        case "${pkg}" in
            *[!0-9]*)
                uid=$(awk -v p="${pkg}" '$1 == p { print $2; exit }' "${system_packages_file}" 2>/dev/null)
                if [ -z "${uid}" ]; then
                    uid="$(dumpsys package "${pkg}" 2>/dev/null | grep -m1 'appId=' | awk -F= '{print $2}' | tr -dc '0-9')"
                fi
                if [ -z "${uid}" ]; then
                    log "warn: ${package} 未找到对应应用 UID，已跳过"
                    continue
                fi
                ;;
            *)
                uid="${pkg}"
                ;;
        esac

        if [ -n "${hd_prefix}" ]; then
            # Android 真实 UID = userId * 100000 + appId（appId 为主用户 uid 低 5 位）
            real_uid=$(( hd_prefix * 100000 + uid ))
        else
            real_uid="${uid}"
        fi

        if [ "${_mode}" = "blacklist" ]; then
            log "info: 排除 ${package} (uid ${real_uid})"
        else
            log "info: 代理 ${package} (uid ${real_uid})"
        fi
        echo "${real_uid}" >> "${appuid_file}"
    done
    [ -f "${appuid_file}" ] && sort -un -o "${appuid_file}" "${appuid_file}"
}

port_detection() {
    kernel_pid=$(busybox pidof ${kernel_bin})
    if [ -z "${kernel_pid}" ]; then
        log "err: 内核未运行, 无法检测端口."
        exit 1
    fi

    # 修复：ss 不同实现有无 Netid 首列会导致本地地址落在第 4 或第 5 列（原逻辑 ss -antup 取 $5 并 awk -F: '{print $2}'，
    # 在部分实现上取到对端端口或 IPv6 段，误报端口启动失败并杀掉正常运行的内核）。
    # 改为直接读取内核 /proc/net/tcp(6)/udp(6) 第 2 列 local_address（内核固定 ABI，列位置永不变）解析本地监听端口。
    _hex_ports=$(
        {
            awk 'NR>1 && $4=="0A" {print $2}' /proc/net/tcp /proc/net/tcp6 2>/dev/null
            awk 'NR>1 {print $2}' /proc/net/udp /proc/net/udp6 2>/dev/null
        } | awk -F: '{print $2}' | sort -u
    )
    kernel_ports=""
    for _hp in ${_hex_ports}; do
        case "${_hp}" in ""|*[!0-9A-Fa-f]*) continue ;; esac
        kernel_ports="${kernel_ports} $((0x${_hp}))"
    done

    fail=0
    # TUN 模式下本地流量走网卡而非本地 tproxy 监听，不强制要求 tproxy 端口
    if [ -n "${tproxy_port}" ] && [ "${tun_status}" != "true" ]; then
        case " ${kernel_ports} " in
            *" ${tproxy_port} "*) log "info: tproxy 监听端口 ${tproxy_port} 正常." ;;
            *) log "err: tproxy 监听端口 ${tproxy_port} 未在 /proc/net 中确认监听."; fail=1 ;;
        esac
    fi
    if [ -n "${dns_port}" ]; then
        case " ${kernel_ports} " in
            *" ${dns_port} "*) log "info: dns 监听端口 ${dns_port} 正常." ;;
            *) log "err: dns 监听端口 ${dns_port} 未在 /proc/net 中确认监听."; fail=1 ;;
        esac
    fi

    # 外部控制器 HTTP 实测兜底交叉验证（即使解析不到 pid 也能确认核心已就绪）
    if [ -n "${kernel_ui_port}" ] && [ "${kernel_ui_port}" != "0" ]; then
        _code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 ${kernel_ui_secret:+-H "Authorization: Bearer ${kernel_ui_secret}"} "http://127.0.0.1:${kernel_ui_port}/version" 2>/dev/null)
        case "${_code}" in
            200|401) log "info: 外部控制器 127.0.0.1:${kernel_ui_port} 正常响应 (HTTP ${_code})." ;;
            *) log "err: 外部控制器 127.0.0.1:${kernel_ui_port} 未正常响应 (HTTP ${_code})."; fail=1 ;;
        esac
    fi

    [ "${fail}" = "0" ] || exit 1
    exit 0
}

update_pre() {
    flag=false
    if [ "${Geo_auto_update}" != "true" ];then
        if [ "${auto_updateGeoIP}" = "true" ];then
            update_file "${GeoIP_file}" "${GeoIP_url}"
        fi
    if [ "${auto_updateGeoSite}" = "true" ]; then
            update_file "${GeoSite_file}" "${GeoSite_url}"
        fi
    fi
    if [ "${auto_updatemihomo}" = "true" ] || [ ! -f "${kernel_bin}" ]; then
        if check_mihomo_ver ; then
            flag=true
        fi
    fi
    if [ "$(busybox pidof ${kernel_bin})" ] && [ "${flag}" = "true" ]; then
    if [ "${restart_update}" = "true" ];then
            restart
        fi
    fi

}

reload() {
    if [ ! -f "${config_file}" ]; then
        log "err: 缺少config.yaml 配置文件."
        return 1
    fi

    if [ -z "$(busybox pidof ${kernel_bin})" ]; then
        log "err: ${bin_name}未运行 无法热重载配置."
        return 1
    fi

    _tmp_bak="${temporary_config_file}.before_reload"
    [ -f "${temporary_config_file}" ] && cp -f "${temporary_config_file}" "${_tmp_bak}"
    cp -f "${config_file}" "${temporary_config_file}" || { log "err: 复制配置到运行配置失败."; return 1; }

    # 关键修复：先 edit_tun 覆写，再对最终运行时文件预检（原逻辑预检的是未覆写的原文件，覆写后坏配置直接 PUT）
    if [ "${tun_status}" = "true" ] && [ "${auto_config}" = "true" ] && [ "${auto_tun}" = "true" ]; then
        . "${scripts_dir:-/data/adb/akashaProxy/scripts}/tun.edit"
        edit_tun
    fi
    chown ${kernel_user_group} "${temporary_config_file}" 2>/dev/null
    chmod 0644 "${temporary_config_file}"

    check_out=$("${kernel_bin}" -d "${data_dir}" -f "${temporary_config_file}" -t 2>&1)
    if [ $? -ne 0 ]; then
        log "err: 覆写后的运行时配置校验未通过，已回滚临时文件并保留当前运行配置."
        echo "${check_out}" | tail -n 4
        [ -f "${_tmp_bak}" ] && mv -f "${_tmp_bak}" "${temporary_config_file}"
        return 1
    fi

    # curl 必须加 --max-time，防止 API 卡死导致 WebUI 永久 busy
    if [ -n "${kernel_ui_secret}" ]; then
        response=$(curl -s --max-time 25 -o /dev/null -w '%{http_code}' -X PUT             -H "Authorization: Bearer ${kernel_ui_secret}"             -H "Content-Type: application/json"             -d "{\"path\": \"${temporary_config_file}\"}"             "http://127.0.0.1:${kernel_ui_port}/configs?force=true")
    else
        response=$(curl -s --max-time 25 -o /dev/null -w '%{http_code}' -X PUT             -H "Content-Type: application/json"             -d "{\"path\": \"${temporary_config_file}\"}"             "http://127.0.0.1:${kernel_ui_port}/configs?force=true")
    fi

    case "${response}" in
        20*)
            rm -f "${_tmp_bak}"
            log "info: 配置已热重载."
            return 0
            ;;
        *)
            [ -f "${_tmp_bak}" ] && cp -f "${_tmp_bak}" "${temporary_config_file}" && rm -f "${_tmp_bak}"
            case "${response}" in
                401|403) log "err: 热重载被拒绝(${response}) 请检查 secret 是否一致（磁盘临时文件已还原）." ;;
                ""|000)  log "err: 无法连接 external-controller(127.0.0.1:${kernel_ui_port}) 或请求超时（已还原临时文件）." ;;
                *)       log "err: 热重载失败 HTTP ${response}（磁盘临时文件已还原，内存中仍为旧配置）." ;;
            esac
            return 1
            ;;
    esac
}

limit() {
    if [ -z "${Cgroup_memory_limit}" ]; then
        return
    fi

    if [ -z "${Cgroup_memory_path}" ]; then
        Cgroup_memory_path=$(mount | grep cgroup | awk '/memory/{print $3}' | head -1)
        if [ -z "${Cgroup_memory_path}" ]; then
            log "err: 自动获取Cgroup_memory_path失败."
            return
        fi
    fi

    mkdir "${Cgroup_memory_path}/${bin_name}"
    echo $(busybox pidof ${kernel_bin}) >"${Cgroup_memory_path}/${bin_name}/cgroup.procs"
    echo "${Cgroup_memory_limit}" >"${Cgroup_memory_path}/${bin_name}/memory.limit_in_bytes"

    log "info: 限制内存: ${Cgroup_memory_limit}."
}

_tool_rc=0
while getopts ":kfmpusl" signal; do
    case ${signal} in
    u)
        update_pre
        [ $? -ne 0 ] && _tool_rc=1
        ;;
    s)
        reload
        [ $? -ne 0 ] && _tool_rc=1
        ;;
    k)
        if [ "${mode}" = "blacklist" ] || [ "${mode}" = "whitelist" ] || [ "${mode}" = "global" ]; then
            keep_dns
        else
            exit 0
        fi
        ;;
    f)
        find_packages_uid
        ;;
    m)
        if [ "${mode}" = "blacklist" ] && [ "$(busybox pidof ${kernel_bin})" ]; then
            monitor_local_ipv4
        else
            exit 0
        fi
        if [ "${mode}" = "global" ] && [ "$(busybox pidof ${kernel_bin})" ]; then
            monitor_local_ipv4
        else
            exit 0
        fi
        ;;
    p)
        port_detection
        ;;
    l)
        limit
        ;;
    ?)
        echo ""
        ;;
    esac
done
exit ${_tool_rc}
