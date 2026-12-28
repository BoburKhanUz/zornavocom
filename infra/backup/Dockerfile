# zornavo-pg: PostgreSQL 16 + WAL-G + rclone + age + supercronic + backup skriptlari.
# Bitta image ikki xizmat uchun: `postgres` (archive_command -> wal-g) va `backup` (cron).
# Build (repo ildizidan): docker build -f infra/backup/Dockerfile -t zornavo-pg infra
# Versiyalar va SHA256 yig'indilari qat'iy belgilangan; yangilashda ikkalasini ham o'zgartiring.

ARG PG_IMAGE=postgres:16.16-bookworm
ARG GO_IMAGE=golang:1.27.5-bookworm

# gosu: rasmiy postgres image'idagi binar eski Go stdlib bilan yig'ilgan (Trivy CRITICAL, masalan CVE-2025-68121).
# Uni joriy Go bilan manbadan qayta yig'amiz va o'sha yo'lga (/usr/local/bin/gosu) qo'yamiz — Trivy qatlamlarni
# birlashtirganda yangi binar eskisini almashtiradi. Versiya qat'iy (Go modul psevdo-versiyasi, sum.golang.org tekshiradi).
FROM ${GO_IMAGE} AS gosu
ARG GOSU_VERSION=v0.0.0-20261201073459-ac5dd1d74ca5
RUN CGO_ENABLED=0 GOBIN=/out go install -trimpath -ldflags="-s -w" "github.com/tianon/gosu@${GOSU_VERSION}" \
 && /out/gosu --version && /out/gosu nobody true

FROM debian:bookworm-slim AS fetch
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
ARG WALG_VERSION=v3.0.11
ARG WALG_SHA256=c321fd71a43553331a69dae5e96954fd3ccdb4978ff92da2365fa7109e6ef462
ARG RCLONE_VERSION=v1.76.1
ARG RCLONE_SHA256=76e009a1d5d9325eeec3f9e0f6140c48f7b06a8cc66cec4d8ce8f1024ffa6c31
ARG SUPERCRONIC_VERSION=v0.2.52
ARG SUPERCRONIC_SHA256=e618162b8c48b42027460defcfebf68349011c99c65e263a9965623a035be48f
ARG AGE_VERSION=v1.4.0
ARG AGE_SHA256=63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl unzip \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /dl
RUN mkdir -p /out
# wal-g: Ubuntu 22.04 build (glibc 2.35) — Debian bookworm (glibc 2.36) bilan mos.
RUN curl -fsSLo walg.tar.gz "https://github.com/wal-g/wal-g/releases/download/${WALG_VERSION}/wal-g-pg-22.04-amd64.tar.gz" \
 && echo "${WALG_SHA256}  walg.tar.gz" | sha256sum -c - \
 && tar -xzf walg.tar.gz \
 && install -m 0755 wal-g-pg-22.04-amd64 /out/wal-g
RUN curl -fsSLo rclone.zip "https://downloads.rclone.org/${RCLONE_VERSION}/rclone-${RCLONE_VERSION}-linux-amd64.zip" \
 && echo "${RCLONE_SHA256}  rclone.zip" | sha256sum -c - \
 && unzip -q rclone.zip \
 && install -m 0755 "rclone-${RCLONE_VERSION}-linux-amd64/rclone" /out/rclone
RUN curl -fsSLo supercronic "https://github.com/aptible/supercronic/releases/download/${SUPERCRONIC_VERSION}/supercronic-linux-amd64" \
 && echo "${SUPERCRONIC_SHA256}  supercronic" | sha256sum -c - \
 && install -m 0755 supercronic /out/supercronic
# age: mantiqiy dump'larni public kalit bilan shifrlash (logical-dump.sh); yopiq kalit serverda yo'q.
RUN curl -fsSLo age.tar.gz "https://github.com/FiloSottile/age/releases/download/${AGE_VERSION}/age-${AGE_VERSION}-linux-amd64.tar.gz" \
 && echo "${AGE_SHA256}  age.tar.gz" | sha256sum -c - \
 && tar -xzf age.tar.gz \
 && install -m 0755 age/age age/age-keygen /out/

FROM ${PG_IMAGE}
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
LABEL org.opencontainers.image.title="zornavo-pg" \
      org.opencontainers.image.description="PostgreSQL 16 + WAL-G + rclone backup tooling for Zornavo"
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl jq \
 && rm -rf /var/lib/apt/lists/*
COPY --from=fetch /out/wal-g /out/rclone /out/supercronic /out/age /out/age-keygen /usr/local/bin/
# Joriy Go bilan qayta yig'ilgan gosu (yuqoridagi `gosu` stage; entrypoint: `exec gosu postgres ...`).
COPY --from=gosu /out/gosu /usr/local/bin/gosu
COPY backup/scripts/ /opt/zornavo-backup/scripts/
COPY backup/sql/ /opt/zornavo-backup/sql/
COPY backup/crontab /opt/zornavo-backup/crontab
RUN chmod 0755 /opt/zornavo-backup/scripts/*.sh \
 && wal-g --version && rclone version | sed -n 1p && supercronic -version && age --version \
 && gosu --version && gosu postgres true
# Volume nuqtalari postgres egaligida bo'lishi shart: Docker nomlangan volume egasini shu papkadan oladi. Aks holda
# volume root'niki bo'lib, metrika, mantiqiy dump va tiklash sinovi "Permission denied" bilan yiqiladi.
RUN install -d -o postgres -g postgres -m 0755 /metrics \
 && install -d -o postgres -g postgres -m 0700 /scratch
ENV PATH="/opt/zornavo-backup/scripts:${PATH}"
