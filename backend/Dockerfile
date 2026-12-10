FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /server ./cmd/server

# The binary is static and makes no outgoing calls, so it needs no base system.
FROM scratch
COPY --from=build /server /server
USER 65532:65532
# Listen on the container network. Native runs keep the loopback default.
ENV ADDR=0.0.0.0:8080
EXPOSE 8080
ENTRYPOINT ["/server"]
