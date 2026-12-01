FROM node:24.22.3-alpine AS build
WORKDIR /src
COPY web/package.json web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --prefer-offline --no-audit --no-fund
COPY web/index.html web/tsconfig.json web/vite.config.ts ./
RUN --mount=type=bind,source=web/src,target=/src/src \
    --mount=type=bind,source=web/public,target=/src/public \
    npm run build

FROM scratch
COPY --from=build /src/dist/ /dist/
