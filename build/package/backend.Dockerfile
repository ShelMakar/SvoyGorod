FROM golang:1.26.5-alpine3.23 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
RUN --mount=type=bind,source=cmd,target=/src/cmd \
    --mount=type=bind,source=internal,target=/src/internal \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM alpine:3.23
WORKDIR /app
COPY --from=build /out/server ./server
COPY --from=frontend /dist/ ./web/dist/
USER 65532:65532
EXPOSE 8080
CMD ["/app/server"]
