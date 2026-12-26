FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/api/crm-service/package.json ./packages/api/crm-service/
COPY packages/api/n8n-service/package.json ./packages/api/n8n-service/
COPY packages/api/operations-service/package.json ./packages/api/operations-service/
COPY packages/web/package.json ./packages/web/
RUN npm ci --workspace=packages/web --include-workspace-root=false --ignore-scripts --no-audit --no-fund
COPY packages/web/ ./packages/web/
RUN npm run build --workspace=packages/web

FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/api/crm-service/package.json ./packages/api/crm-service/
COPY packages/api/n8n-service/package.json ./packages/api/n8n-service/
COPY packages/api/operations-service/package.json ./packages/api/operations-service/
COPY packages/web/package.json ./packages/web/
RUN npm ci --workspace=packages/web --include-workspace-root=false --omit=dev --ignore-scripts --no-audit --no-fund
COPY --from=builder /app/packages/web/dist/ ./packages/web/dist/
EXPOSE 5173
CMD ["npm", "run", "serve", "--workspace=packages/web"]
