#!/usr/bin/env bash
# Zornavo — yangi Ubuntu 24.04 VPS'ni tayyorlash (afzal.cloud). Idempotent: qayta ishga tushirish xavfsiz.
#
# Foydalanish (root sifatida, serverning konsolida yoki birinchi SSH sessiyada):
#   DEPLOY_SSH_KEYS="ssh-ed25519 AAAA... ism@kompyuter
#   ssh-ed25519 AAAA... github-actions-deploy" \
#   SSH_PORT=22 CF_ONLY=true ./bootstrap.sh
#
# O'zgaruvchilar:
#   DEPLOY_USER       (deploy)  — SSH va deploy uchun yagona foydalanuvchi
#   DEPLOY_SSH_KEYS   (majburiy, agar foydalanuvchida kalit bo'lmasa) — authorized_keys qatorlari
#   SSH_PORT          (22)      — nostandart port (masalan 2222) skanerlardan keladigan shovqinni kamaytiradi
#   SSH_ALLOW_FROM    ()        — SSH'ga faqat shu CIDR'lardan ruxsat (vergul bilan); bo'sh = hamma (kalit + fail2ban)
#   CF_ONLY           (true)    — 80/443 faqat Cloudflare IP'laridan (DOCKER-USER + ipset)
#   SWAP_SIZE         (4G)
#   ZORNAVO_ENVS      (production) — sirlari boot'da chiqariladigan muhitlar (vergul bilan)
#   SKIP_UPGRADE      (false)
#
# MUHIM: skriptni ishga tushirishdan oldin serverga ikkinchi SSH sessiya oching va yangi port/kalit
# bilan kira olishingizni tekshirmaguncha uni yopmang.
set -euo pipefail

DEPLOY_USER="${DEPLOY_USER:-deploy}"
SSH_PORT="${SSH_PORT:-22}"
SSH_ALLOW_FROM="${SSH_ALLOW_FROM:-}"
CF_ONLY="${CF_ONLY:-true}"
SWAP_SIZE="${SWAP_SIZE:-4G}"
ZORNAVO_ENVS="${ZORNAVO_ENVS:-production}"
SKIP_UPGRADE="${SKIP_UPGRADE:-false}"
SOPS_VERSION="v3.13.3"
SOPS_SHA256="e5bec3346a873ae91d871550f3e698c1aad962aff462a080e40f25fde17fef6b"

here="$(cd "$(dirname "$0")" && pwd)"
export DEBIAN_FRONTEND=noninteractive

log() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mXATO: %s\033[0m\n' "$*" >&2; exit 1; }

# Faylni faqat mazmuni o'zgargan bo'lsa yozadi. Qaytish kodi: 0 = o'zgardi, 1 = o'zgarmadi.
write_file() {
  local path="$1" mode="${2:-0644}" tmp
  tmp="$(mktemp)"
  cat >"$tmp"
  if [[ -f "$path" ]] && cmp -s "$tmp" "$path"; then
    rm -f "$tmp"
    return 1
  fi
  install -D -m "$mode" "$tmp" "$path"
  rm -f "$tmp"
  return 0
}

# ------------------------------------------------------------------ tekshiruvlar
[[ "$(id -u)" -eq 0 ]] || die "root sifatida ishga tushiring"
# shellcheck source=/dev/null
. /etc/os-release
[[ "${ID:-}" == "ubuntu" && "${VERSION_ID:-}" == "24.04" ]] || die "faqat Ubuntu 24.04 qo'llab-quvvatlanadi (${PRETTY_NAME:-?})"
if ! [[ "$SSH_PORT" =~ ^[0-9]+$ ]] || (( SSH_PORT < 1 || SSH_PORT > 65535 )); then
  die "SSH_PORT noto'g'ri"
fi

# ------------------------------------------------------------------ paketlar
log "Paketlar"
apt-get update -q
if [[ "$SKIP_UPGRADE" != "true" ]]; then
  apt-get -y -q -o Dpkg::Options::=--force-confold full-upgrade
fi
apt-get install -y -q --no-install-recommends \
  ca-certificates curl gnupg lsb-release jq rsync unzip git \
  ufw fail2ban ipset iptables \
  unattended-upgrades apt-listchanges needrestart \
  chrony auditd audispd-plugins \
  logrotate age openssl htop iotop sysstat

# sops (Ubuntu repo'da yo'q) — qat'iy versiya + SHA256
if ! command -v sops >/dev/null || [[ "$(sops --version 2>/dev/null | awk '/sops/{print "v"$2; exit}')" != "$SOPS_VERSION" ]]; then
  log "sops ${SOPS_VERSION}"
  tmp="$(mktemp)"
  curl -fsSLo "$tmp" "https://github.com/getsops/sops/releases/download/${SOPS_VERSION}/sops-${SOPS_VERSION}.linux.amd64"
  echo "${SOPS_SHA256}  ${tmp}" | sha256sum -c -
  install -m 0755 "$tmp" /usr/local/bin/sops
  rm -f "$tmp"
fi

# ------------------------------------------------------------------ vaqt
log "Vaqt sinxronizatsiyasi (chrony, UTC)"
timedatectl set-timezone UTC
systemctl enable --now chrony

# ------------------------------------------------------------------ deploy foydalanuvchisi
log "Foydalanuvchi: ${DEPLOY_USER}"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "Zornavo deploy" "$DEPLOY_USER"
fi
passwd -l "$DEPLOY_USER" >/dev/null   # parol bilan kirish yo'q
install -d -m 0700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/${DEPLOY_USER}/.ssh"
auth_keys="/home/${DEPLOY_USER}/.ssh/authorized_keys"
if [[ -n "${DEPLOY_SSH_KEYS:-}" ]]; then
  touch "$auth_keys"
  while IFS= read -r key; do
    [[ -z "$key" ]] && continue
    [[ "$key" =~ ^(ssh-ed25519|ecdsa-sha2-nistp256|sk-ssh-ed25519@openssh.com|ssh-rsa)\  ]] || die "noto'g'ri SSH kalit: ${key:0:30}..."
    grep -qxF "$key" "$auth_keys" || echo "$key" >>"$auth_keys"
  done <<<"$DEPLOY_SSH_KEYS"
fi
[[ -s "$auth_keys" ]] || die "${auth_keys} bo'sh — DEPLOY_SSH_KEYS bering (aks holda serverga kira olmaysiz)"
chown "$DEPLOY_USER:$DEPLOY_USER" "$auth_keys"
chmod 0600 "$auth_keys"
# sudo: faqat parol bilan emas, kalit bilan kiriladi; sudo uchun alohida parol qo'yish tavsiya etiladi
# (passwd deploy). Avtomatik deploy sudo talab qilmaydi.
usermod -aG sudo "$DEPLOY_USER"

# ------------------------------------------------------------------ SSH hardening
log "SSH (port ${SSH_PORT}, faqat kalit, root yo'q)"
allow_users="$DEPLOY_USER"
if write_file /etc/ssh/sshd_config.d/00-zornavo.conf 0644 <<EOF
# Zornavo SSH siyosati (bootstrap.sh). Bu fayl birinchi o'qiladi — qiymatlari ustun.
Port ${SSH_PORT}
AddressFamily any
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
PubkeyAuthentication yes
AuthenticationMethods publickey
AllowUsers ${allow_users}
MaxAuthTries 3
MaxSessions 4
LoginGraceTime 30
ClientAliveInterval 300
ClientAliveCountMax 2
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding local
PermitTunnel no
PermitUserEnvironment no
UseDNS no
LogLevel VERBOSE
KexAlgorithms sntrup761x25519-sha512@openssh.com,curve25519-sha256,curve25519-sha256@libssh.org
Ciphers chacha20-poly1305@openssh.com,aes256-gcm@openssh.com,aes128-gcm@openssh.com
MACs hmac-sha2-512-etm@openssh.com,hmac-sha2-256-etm@openssh.com
HostKeyAlgorithms ssh-ed25519,sk-ssh-ed25519@openssh.com,rsa-sha2-512,rsa-sha2-256
EOF
then
  sshd_changed=true
else
  sshd_changed=false
fi
# Kuchsiz host kalitlarini olib tashlash (ed25519 va rsa qoladi)
rm -f /etc/ssh/ssh_host_ecdsa_key /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_dsa_key*
sshd -t || die "sshd konfiguratsiyasi xato — o'zgarishlar qo'llanmadi"

# ------------------------------------------------------------------ firewall (ufw)
log "ufw"
ufw --force default deny incoming >/dev/null
ufw --force default allow outgoing >/dev/null
ufw --force default deny routed >/dev/null   # Docker o'z zanjirlarini boshqaradi
if [[ -n "$SSH_ALLOW_FROM" ]]; then
  IFS=',' read -r -a ssh_cidrs <<<"$SSH_ALLOW_FROM"
  for c in "${ssh_cidrs[@]}"; do
    ufw allow from "${c// /}" to any port "$SSH_PORT" proto tcp comment "ssh" >/dev/null
  done
else
  ufw limit "${SSH_PORT}/tcp" comment "ssh" >/dev/null
fi
# 80/443: Docker published portlari ufw'ni chetlab o'tadi; haqiqiy cheklov cloudflare-ips.sh (DOCKER-USER).
ufw allow 80/tcp comment "http (Cloudflare-only DOCKER-USER'da)" >/dev/null
ufw allow 443/tcp comment "https (Cloudflare-only DOCKER-USER'da)" >/dev/null
# Eski 22-port qoidasi (port o'zgartirilgan bo'lsa) olib tashlanadi
if [[ "$SSH_PORT" != "22" ]]; then
  ufw delete limit 22/tcp >/dev/null 2>&1 || true
  ufw delete allow 22/tcp >/dev/null 2>&1 || true
  ufw delete allow OpenSSH >/dev/null 2>&1 || true
fi
ufw logging low >/dev/null
ufw --force enable >/dev/null

# SSH'ni qayta ishga tushirish (socket activation o'chiriladi: port aniq sshd_config'dan olinadi)
if systemctl is-enabled ssh.socket >/dev/null 2>&1; then
  systemctl disable --now ssh.socket
  sshd_changed=true
fi
systemctl enable ssh.service >/dev/null
if [[ "$sshd_changed" == "true" ]]; then
  systemctl restart ssh.service
fi

# ------------------------------------------------------------------ fail2ban
log "fail2ban"
if write_file /etc/fail2ban/jail.d/zornavo.local 0644 <<EOF
[DEFAULT]
bantime = 1h
bantime.increment = true
bantime.maxtime = 1w
findtime = 10m
maxretry = 5
banaction = ufw
backend = systemd

[sshd]
enabled = true
port = ${SSH_PORT}
mode = aggressive
EOF
then
  systemctl restart fail2ban
fi
systemctl enable --now fail2ban >/dev/null

# ------------------------------------------------------------------ avtomatik xavfsizlik yangilanishlari
log "unattended-upgrades"
write_file /etc/apt/apt.conf.d/20auto-upgrades 0644 <<'EOF' || true
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Download-Upgradeable-Packages "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
write_file /etc/apt/apt.conf.d/52zornavo-unattended 0644 <<'EOF' || true
// Faqat xavfsizlik yangilanishlari. Docker paketlari qo'lda (rejali) yangilanadi — konteynerlar
// kutilmaganda qayta ishga tushmasligi uchun.
Unattended-Upgrade::Allowed-Origins {
  "${distro_id}:${distro_codename}-security";
  "${distro_id}ESMApps:${distro_codename}-apps-security";
  "${distro_id}ESM:${distro_codename}-infra-security";
};
Unattended-Upgrade::Package-Blacklist {
  "docker-ce";
  "docker-ce-cli";
  "containerd.io";
  "docker-compose-plugin";
  "docker-buildx-plugin";
};
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
// Avtomatik reboot o'chirilgan (DB serveri). /var/run/reboot-required ni monitoring kuzatadi;
// reboot rejali texnik oynada qo'lda qilinadi.
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::SyslogEnable "true";
EOF
systemctl enable --now unattended-upgrades >/dev/null

# ------------------------------------------------------------------ swap
if ! swapon --show --noheadings | grep -q .; then
  log "Swap ${SWAP_SIZE}"
  fallocate -l "$SWAP_SIZE" /swapfile
  chmod 0600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

# ------------------------------------------------------------------ sysctl
log "sysctl"
write_file /etc/sysctl.d/99-zornavo.conf 0644 <<'EOF' || true
# --- Xotira (Redis/PostgreSQL) ---
vm.swappiness = 10
vm.overcommit_memory = 1
vm.max_map_count = 262144
vm.dirty_background_ratio = 5
vm.dirty_ratio = 15

# --- Fayllar ---
fs.file-max = 2097152
fs.inotify.max_user_watches = 524288
fs.inotify.max_user_instances = 1024
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
fs.suid_dumpable = 0

# --- Tarmoq: unumdorlik ---
net.core.somaxconn = 4096
net.core.netdev_max_backlog = 16384
net.ipv4.tcp_max_syn_backlog = 8192
net.ipv4.ip_local_port_range = 10240 65535
net.ipv4.tcp_fin_timeout = 15
net.ipv4.tcp_tw_reuse = 1
net.ipv4.tcp_keepalive_time = 300
net.ipv4.tcp_keepalive_intvl = 30
net.ipv4.tcp_keepalive_probes = 5
net.ipv4.tcp_mtu_probing = 1
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216

# --- Tarmoq: xavfsizlik ---
net.ipv4.ip_forward = 1
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 2
net.ipv4.conf.default.rp_filter = 2
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.secure_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv6.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_source_route = 0
net.ipv4.conf.all.log_martians = 1
net.ipv4.icmp_echo_ignore_broadcasts = 1
net.ipv4.icmp_ignore_bogus_error_responses = 1

# --- Kernel hardening ---
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
kernel.yama.ptrace_scope = 1
kernel.unprivileged_bpf_disabled = 1
net.core.bpf_jit_harden = 2
kernel.sysrq = 0
EOF
modprobe tcp_bbr 2>/dev/null || true
grep -qx tcp_bbr /etc/modules-load.d/zornavo.conf 2>/dev/null || echo tcp_bbr >>/etc/modules-load.d/zornavo.conf
sysctl --system >/dev/null

write_file /etc/security/limits.d/zornavo.conf 0644 <<'EOF' || true
*    soft nofile 1048576
*    hard nofile 1048576
root soft nofile 1048576
root hard nofile 1048576
EOF

install -m 0644 "${here}/files/disable-thp.service" /etc/systemd/system/disable-thp.service
systemctl daemon-reload
systemctl enable --now disable-thp.service >/dev/null

# ------------------------------------------------------------------ jurnallar
log "journald va logrotate"
if write_file /etc/systemd/journald.conf.d/zornavo.conf 0644 <<'EOF'
[Journal]
Storage=persistent
Compress=yes
SystemMaxUse=1G
SystemKeepFree=2G
MaxRetentionSec=1month
EOF
then
  systemctl restart systemd-journald
fi
write_file /etc/logrotate.d/zornavo 0644 <<'EOF' || true
/var/log/zornavo/*.log {
  weekly
  rotate 12
  compress
  delaycompress
  missingok
  notifempty
  create 0640 root adm
}
EOF
install -d -m 0750 -o root -g adm /var/log/zornavo

# ------------------------------------------------------------------ auditd
log "auditd"
if write_file /etc/audit/rules.d/zornavo.rules 0640 <"${here}/files/audit.rules"; then
  augenrules --load >/dev/null || true
fi
systemctl enable --now auditd >/dev/null

# ------------------------------------------------------------------ Docker Engine
log "Docker Engine + compose plugin"
if [[ ! -f /etc/apt/keyrings/docker.asc ]]; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
fi
if write_file /etc/apt/sources.list.d/docker.list 0644 <<EOF
deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable
EOF
then
  apt-get update -q
fi
apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
if write_file /etc/docker/daemon.json 0644 <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" },
  "live-restore": true,
  "userland-proxy": false,
  "no-new-privileges": true,
  "icc": false,
  "default-address-pools": [{ "base": "172.20.0.0/14", "size": 24 }],
  "default-ulimits": { "nofile": { "Name": "nofile", "Soft": 1048576, "Hard": 1048576 } },
  "features": { "buildkit": true }
}
EOF
then
  systemctl restart docker
fi
systemctl enable --now docker containerd >/dev/null
# Eslatma: docker guruhi root'ga teng huquq beradi; deploy foydalanuvchisi shuning uchun faqat kalit bilan kiradi.
usermod -aG docker "$DEPLOY_USER"

# ------------------------------------------------------------------ Zornavo kataloglari
log "Zornavo kataloglari"
install -d -m 0750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /opt/zornavo /opt/zornavo/state /opt/zornavo/runtime
install -d -m 0750 -o root -g "$DEPLOY_USER" /etc/zornavo
install -d -m 0755 /var/lib/zornavo
write_file /etc/tmpfiles.d/zornavo.conf 0644 <<EOF || true
# Sirlar faqat RAM'da (tmpfs): /run/zornavo/<env>/
d /run/zornavo 0700 ${DEPLOY_USER} ${DEPLOY_USER} -
EOF
systemd-tmpfiles --create /etc/tmpfiles.d/zornavo.conf

# age kaliti (server identifikatori) — sops fayllarni faqat shu server (va egasining offline kaliti) ochadi
if [[ ! -s /etc/zornavo/age.key ]]; then
  log "age kaliti yaratilmoqda"
  age-keygen -o /etc/zornavo/age.key 2>/dev/null
fi
chown root:"$DEPLOY_USER" /etc/zornavo/age.key
chmod 0640 /etc/zornavo/age.key
age_pub="$(age-keygen -y /etc/zornavo/age.key)"

# systemd: sirlarni boot'da chiqarish + Cloudflare firewall
install -m 0644 "${here}/files/zornavo-secrets@.service" /etc/systemd/system/zornavo-secrets@.service
install -m 0644 "${here}/files/zornavo-cloudflare-firewall.service" /etc/systemd/system/zornavo-cloudflare-firewall.service
install -m 0644 "${here}/files/zornavo-cloudflare-firewall.timer" /etc/systemd/system/zornavo-cloudflare-firewall.timer
systemctl daemon-reload
IFS=',' read -r -a envs <<<"$ZORNAVO_ENVS"
for e in "${envs[@]}"; do
  systemctl enable "zornavo-secrets@${e// /}.service" >/dev/null
done

if [[ "$CF_ONLY" == "true" ]]; then
  log "80/443 faqat Cloudflare IP'laridan"
  install -d -m 0755 /opt/zornavo/infra/server
  if [[ "$here" != "/opt/zornavo/infra/server" ]]; then
    install -m 0755 "${here}/cloudflare-ips.sh" /opt/zornavo/infra/server/cloudflare-ips.sh
  fi
  systemctl enable --now zornavo-cloudflare-firewall.service zornavo-cloudflare-firewall.timer >/dev/null
  systemctl restart zornavo-cloudflare-firewall.service
else
  systemctl disable --now zornavo-cloudflare-firewall.service zornavo-cloudflare-firewall.timer >/dev/null 2>&1 || true
  "${here}/cloudflare-ips.sh" remove || true
fi

# ------------------------------------------------------------------ yakun
cat <<EOF

=====================================================================
 Tayyor. Keyingi qadamlar (infra/README.md -> "Serverni birinchi marta sozlash"):

 1) YANGI terminalda tekshiring:  ssh -p ${SSH_PORT} ${DEPLOY_USER}@<server-ip>
 2) Server age public kaliti (infra/.sops.yaml ga qo'shing):
      ${age_pub}
 3) Cloudflare Origin sertifikati: /opt/zornavo/infra/prod/traefik/certs/origin.{pem,key}
 4) GitHub Environment secrets: SSH_HOST, SSH_PORT=${SSH_PORT}, SSH_USER=${DEPLOY_USER},
    SSH_PRIVATE_KEY, SSH_KNOWN_HOSTS  (ssh-keyscan -p ${SSH_PORT} <server-ip>)
 5) Sudo paroli (ixtiyoriy, tavsiya): passwd ${DEPLOY_USER}
=====================================================================
EOF
