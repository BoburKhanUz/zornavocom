# Zornavo'ni boshqa loyiha ishlayotgan serverga joylash (GitHub Actions orqali)

Bu yo'riqnoma serverda **boshqa loyiha allaqachon 80/443 portlarni egallagan** holat uchun. Alohida, bo'sh server
bo'lsa — `infra/README.md` dagi to'liq yo'l (`infra/server/bootstrap.sh`) ishlatiladi.

## Qanday ishlaydi

1. `main` ga push (yoki Actions → **Deploy** → Run workflow → `production`).
2. GitHub 7 ta Docker image yig'adi (api, api-migrate, worker, web, studio, admin, pg), Trivy bilan tekshiradi va
   GHCR'ga (`ghcr.io/<owner>/zornavo-*`) yuklaydi.
3. Production Environment'da tasdiqlovchi (Required reviewer) **Approve** bosadi.
4. GitHub serverga SSH orqali kiradi, `infra/` papkasini `/opt/zornavo/infra` ga ko'chiradi va
   `infra/prod/deploy.sh production deploy <sha>` ni chaqiradi: sirlarni ochish → image'larni tortish → migratsiya →
   ishga tushirish → health tekshiruvi → xato bo'lsa avtomatik oldingi versiyaga qaytish.
5. Zornavo'ning Traefik'i faqat `127.0.0.1:8080/8443` da tinglaydi. Serverdagi mavjud proxy (nginx) Zornavo
   domenlarini SNI bo'yicha shu portga **shifrni ochmasdan** uzatadi; boshqa loyiha domenlari avvalgidek ishlaydi.

Zornavo o'z Docker tarmoqlari, bazasi, Redis'i va volume'lari bilan alohida `zornavo` compose loyihasi sifatida
ishlaydi — boshqa loyihaning konteynerlari, bazasi va fayllariga tegmaydi.

## ⚠️ Umumiy serverda nima QILINMAYDI

- `infra/server/bootstrap.sh` **ishga tushirilmaydi**: u SSH siyosati, firewall (DOCKER-USER), `/etc/docker/daemon.json`
  ni o'zgartiradi — boshqa loyihaga ta'sir qiladi.
- Boshqa loyihaning nginx `http` bloklari o'zgarmaydi; faqat `stream` bloki qo'shiladi (pastda) va 443 ni tinglash
  `stream` ga o'tadi.

## 1. Serverni tayyorlash (bir marta, root sifatida)

Talab: Docker 24+ va `docker compose` v2, kamida 4 vCPU / 8 GB RAM / 80 GB disk (boshqa loyihadan tashqari).

```bash
# deploy foydalanuvchisi (GitHub shu nom bilan kiradi)
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
mkdir -p /opt/zornavo /etc/zornavo /run/zornavo
chown -R deploy:deploy /opt/zornavo /run/zornavo

# sops + age (sirlarni shifrlash)
apt-get install -y age
curl -fsSLo /usr/local/bin/sops https://github.com/getsops/sops/releases/download/v3.10.2/sops-v3.10.2.linux.amd64
chmod +x /usr/local/bin/sops

# age kaliti FAQAT serverda yaratiladi va hech qayerga yuborilmaydi
age-keygen -o /etc/zornavo/age.key
chown deploy:deploy /etc/zornavo/age.key && chmod 0400 /etc/zornavo/age.key
grep "public key" /etc/zornavo/age.key     # shu "age1..." qatorini 3-qadamda ishlatasiz (bu ochiq kalit)
```

GitHub uchun alohida SSH kalit (o'z kompyuteringizda):

```bash
ssh-keygen -t ed25519 -f ~/.ssh/zornavo-deploy -N "" -C github-actions-deploy
```

`~/.ssh/zornavo-deploy.pub` mazmunini serverda `/home/deploy/.ssh/authorized_keys` ga qo'shing
(`chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys`, egasi `deploy`).

## 2. Mavjud nginx'ni ulash (SNI passthrough)

Zornavo TLS'ni o'zi (Cloudflare Origin sertifikati + Authenticated Origin Pulls) boshqaradi, shuning uchun nginx
shifrni ochmaydi — faqat SNI'ga qarab uzatadi. Asl manzil PROXY protocol bilan saqlanadi.

1. Boshqa loyihaning `listen 443 ssl` qatorlarini `listen 127.0.0.1:4443 ssl` ga o'zgartiring
   (`grep -rn "listen.*443" /etc/nginx/`). Agar ular `$remote_addr` dan foydalansa, o'sha server bloklariga
   `listen 127.0.0.1:4443 ssl proxy_protocol;` va `set_real_ip_from 127.0.0.1; real_ip_header proxy_protocol;` qo'shing.
2. `/etc/nginx/nginx.conf` ning eng oxiriga (`http {}` dan tashqarida):

```nginx
stream {
    map $ssl_preread_server_name $zn_upstream {
        zornavo.com          zornavo;
        www.zornavo.com      zornavo;
        ~^[a-z0-9-]+\.zornavo\.com$  zornavo;
        default              other;
    }
    upstream zornavo { server 127.0.0.1:8443; }
    upstream other   { server 127.0.0.1:4443; }
    server {
        listen 443;
        listen [::]:443;
        ssl_preread on;
        proxy_protocol on;
        proxy_pass $zn_upstream;
    }
}
```

3. 80-port (HTTP → HTTPS yo'naltirish) uchun boshqa loyihaning `http` qismiga:

```nginx
server {
    listen 80;
    server_name zornavo.com *.zornavo.com;
    return 301 https://$host$request_uri;
}
```

4. Tekshirish va qayta yuklash: `nginx -t && systemctl reload nginx`. `stream` moduli yo'q bo'lsa:
   `apt-get install -y libnginx-mod-stream`.

> Caddy yoki Traefik ishlatilsa ham xuddi shu g'oya: Zornavo domenlari uchun TCP/SNI passthrough
> `127.0.0.1:8443` ga, PROXY protocol v2 yoqilgan holda.

## 3. Sirlar (production.env)

O'z kompyuteringizda (repo ichida):

1. `infra/.sops.yaml` ga 1-qadamdagi server **public key** (`age1...`) va o'zingizning (egasining) age public kalitingizni
   yozing (namuna kalitlar bilan `secrets.sh` ishlamaydi). Egasining kaliti: `age-keygen -o ~/zornavo-owner.age`
   (yopiq qismi faqat sizda, parol menejerida saqlanadi).
2. `cp infra/prod/.env.prod.example /tmp/production.env` va to'ldiring (`change-me` qiymatlar, `IMAGE_REGISTRY=ghcr.io/<owner>`,
   `WORKER_ENABLED=true`; batafsil `docs/runbooks/first-deploy.md` → 3). Umumiy server uchun albatta:

```dotenv
TRAEFIK_BIND=127.0.0.1
TRAEFIK_HTTP_PORT=8080
TRAEFIK_HTTPS_PORT=8443
```

   Boshqa loyiha Docker tarmoqlari `172.30.10.0/24` yoki `172.30.20.0/24` bilan to'qnashsa (`docker network inspect`),
   `EDGE_SUBNET`, `TRAEFIK_EDGE_IP`, `EGRESS_SUBNET` ni o'zgartiring va `infra/prod/traefik/traefik.yml` dagi
   `proxyProtocol.trustedIPs` shlyuzlarini moslang.
3. `infra/prod/secrets.sh encrypt production /tmp/production.env && shred -u /tmp/production.env`
4. `infra/prod/secrets.sh check production` → `infra/prod/secrets/production.env.sops` ni commit qiling
   (u shifrlangan; ochiq fayl hech qachon commit qilinmaydi).

SMS, to'lov, Google/Apple/Telegram kalitlari bu faylga emas — ishga tushgach admin panel → **Integratsiyalar** da
kiritiladi (shifrlangan holda bazada saqlanadi).

## 4. GitHub sozlamalari

**Settings → Environments → New environment → `production`:**

| Tur | Nom | Qiymat |
| --- | --- | --- |
| Secret | `SSH_HOST` | server IP yoki hostname |
| Secret | `SSH_PORT` | `22` (yoki o'zingizniki) |
| Secret | `SSH_USER` | `deploy` |
| Secret | `SSH_PRIVATE_KEY` | `~/.ssh/zornavo-deploy` faylining **to'liq** mazmuni |
| Secret | `SSH_KNOWN_HOSTS` | `ssh-keyscan -p 22 -t ed25519 <IP>` natijasi |
| Variable | `PUBLIC_API_URL` | `https://api.zornavo.com` |
| Variable | `DEPLOY_PATH` | `/opt/zornavo` |

Environment himoyasi: **Required reviewers** (o'zingiz) va **Deployment branches: `main`**.

**Settings → Secrets and variables → Actions → Variables:** `STAGING_ENABLED=false`,
`NEXT_PUBLIC_API_URL=https://api.zornavo.com`.

**Settings → Actions → General → Workflow permissions:** Read repository contents (image'lar uchun `packages: write`
workflow o'zida so'raladi).

GHCR'ga kirish deploy paytida avtomatik (workflow vaqtinchalik `GITHUB_TOKEN` bilan login qilib, oxirida logout qiladi).

## 5. Birinchi deploy

1. DNS (Cloudflare, `zornavo.com` zonasi): `@`, `www`, `api`, `artist`, `leybl`, `label`, `admin` → server IP,
   **Proxied**. SSL/TLS: **Full (strict)**, Authenticated Origin Pulls: **on**. Origin sertifikati:
   `infra/README.md` → "Cloudflare".
2. Kodni `main` ga birlashtiring (PR) → Actions → **Deploy** avtomatik boshlanadi → production bosqichida **Approve**.
3. Tekshirish: `https://api.zornavo.com/health`, `https://zornavo.com`, `https://admin.zornavo.com`.
4. Birinchi super admin: `docs/runbooks/first-deploy.md` → 7-bo'lim.

Server qayta yoqilgandan keyin (bootstrap'siz serverda systemd xizmati yo'q):

```bash
sudo -u deploy /opt/zornavo/infra/prod/deploy.sh production up
```

Orqaga qaytish: `sudo -u deploy /opt/zornavo/infra/prod/deploy.sh production rollback`.
