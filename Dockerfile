# syntax=docker/dockerfile:1

# Build the web app and the API bundle. The API is bundled by esbuild, so the
# runtime image needs only the build output, not node_modules.
FROM node:24-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.23.0
COPY . .
RUN pnpm install --frozen-lockfile \
      --filter "@workspace/face-translate..." \
      --filter "@workspace/api-server..."
# The Vite config requires PORT and BASE_PATH at build time.
RUN PORT=8080 BASE_PATH=/ pnpm --filter @workspace/face-translate run build \
 && pnpm --filter @workspace/api-server run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080
COPY --from=build /app/artifacts/face-translate/server.mjs /app/artifacts/face-translate/start.mjs ./artifacts/face-translate/
COPY --from=build /app/artifacts/face-translate/dist ./artifacts/face-translate/dist
COPY --from=build /app/artifacts/api-server/dist ./artifacts/api-server/dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/livez').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "artifacts/face-translate/start.mjs"]
