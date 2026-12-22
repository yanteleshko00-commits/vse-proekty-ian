FROM node:22-bookworm-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates fonts-dejavu-core fonts-liberation python3 python3-venv && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && npx playwright install --with-deps chromium
COPY . .
RUN node --check server.js && node --check nexora/server.js && node --test nexora/test/telegram-*.test.mjs nexora/test/paid-project-editor.test.mjs nexora/test/featured-examples.test.mjs scripts/yookassa-billing.test.mjs scripts/telegram-photos.test.mjs
RUN cd nexora && python3 -m venv .venv && .venv/bin/pip install --no-cache-dir reportlab && .venv/bin/python generate_pdfs.py
ENV MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=131072 VIPS_CONCURRENCY=1
ENV NODE_ENV=production PORT=10000 GENERATION_JOBS_DIR=/data/generation-jobs
EXPOSE 10000
CMD ["node","--expose-gc","amvera-start.mjs"]
