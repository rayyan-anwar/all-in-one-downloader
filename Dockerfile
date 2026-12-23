FROM python:3.12-slim

ARG DENO_VERSION=2.9.10
ARG BGUTIL_VERSION=2.0.2
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8000 DENO_INSTALL=/usr/local
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl unzip git \
    && curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh -s v${DENO_VERSION} \
    && deno --version \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend ./backend
RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /tmp/aio-downloader \
    && chown -R appuser:appuser /app /tmp/aio-downloader /home/appuser
USER appuser
# Install the recommended yt-dlp PO-token generation script locally. This is
# used by the bgutil plugin; it is not exposed as a public network service.
RUN git clone --depth 1 --branch ${BGUTIL_VERSION} https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git /home/appuser/bgutil-ytdlp-pot-provider \
    && cd /home/appuser/bgutil-ytdlp-pot-provider/server \
    && deno install --allow-scripts=npm:canvas --frozen
EXPOSE 8000
CMD ["sh", "-c", "gunicorn --bind 0.0.0.0:${PORT:-8000} --workers 1 --threads 8 --timeout 0 backend.app:APP"]
