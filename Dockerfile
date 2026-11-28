FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates fonts-dejavu-core fonts-liberation && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
ENV PLAYWRIGHT_BROWSERS_PATH=0
RUN npx playwright install --with-deps chromium
COPY . .
RUN npm test
ENV NODE_ENV=production PORT=10000 GENERATION_JOBS_DIR=/data/generation-jobs
EXPOSE 10000
CMD ["npm","start"]
