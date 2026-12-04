# glpi-mcp com transporte HTTP, para ficar atrás de um gateway MCP (rede interna).
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
COPY src ./src
RUN npm ci --ignore-scripts && npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production TRANSPORT=http MCP_HTTP_PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
