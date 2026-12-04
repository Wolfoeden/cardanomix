FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && chmod +x scripts/entrypoint.sh scripts/backup-postgres.sh
ENV NODE_ENV=production
EXPOSE 8080
CMD ["sh", "scripts/entrypoint.sh"]
