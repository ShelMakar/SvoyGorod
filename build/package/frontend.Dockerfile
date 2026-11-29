FROM node:24.22.3-alpine AS build
WORKDIR /src
COPY web/package.json web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM scratch
COPY --from=build /src/dist/ /dist/
