FROM node:22-slim

USER root

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    bash \
    ca-certificates \
    git \
    openssl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED="1"

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

RUN mkdir -p /logs/verifier \
  && echo 0 > /logs/verifier/reward.txt

RUN DATABASE_URL="postgresql://user:password@localhost:5432/safechat?schema=public" \
  npx prisma generate
RUN npm run lint
RUN DATABASE_URL="postgresql://user:password@localhost:5432/safechat?schema=public" \
  NEXTAUTH_SECRET="fake-build-only-secret" \
  NEXTAUTH_URL="http://localhost:3000" \
  NEXT_PUBLIC_BASE_URL="http://localhost:3000" \
  EMAIL_USER="test@example.invalid" \
  EMAIL_PASS="test-password" \
  S3_BUCKET="safechat-test-bucket" \
  S3_REGION="us-east-1" \
  S3_PUBLIC_BASE_URL="http://localhost:9000/safechat-test-bucket" \
  npm test
RUN npm run typecheck
RUN DATABASE_URL="postgresql://user:password@localhost:5432/safechat?schema=public" \
  NEXTAUTH_SECRET="fake-build-only-secret" \
  NEXTAUTH_URL="http://localhost:3000" \
  NEXT_PUBLIC_BASE_URL="http://localhost:3000" \
  EMAIL_USER="test@example.invalid" \
  EMAIL_PASS="test-password" \
  S3_BUCKET="safechat-test-bucket" \
  S3_REGION="us-east-1" \
  S3_PUBLIC_BASE_URL="http://localhost:9000/safechat-test-bucket" \
  npm run build

HEALTHCHECK --interval=5s --timeout=2s --start-period=2s --retries=2 CMD true

CMD ["bash", "-lc", "npm test"]
