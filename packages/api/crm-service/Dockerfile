FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/api/crm-service/package.json ./packages/api/crm-service/
COPY packages/api/n8n-service/package.json ./packages/api/n8n-service/
COPY packages/api/operations-service/package.json ./packages/api/operations-service/
COPY packages/web/package.json ./packages/web/
RUN npm ci --workspace=packages/api/crm-service --include-workspace-root=false --ignore-scripts --no-audit --no-fund
COPY packages/api/crm-service/src/ ./packages/api/crm-service/src/
COPY packages/api/shared/ ./packages/api/shared/
EXPOSE 3001
CMD ["npm", "run", "dev", "--workspace=packages/api/crm-service"]
