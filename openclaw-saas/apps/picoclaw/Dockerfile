FROM debian:12-slim
RUN apt-get update && apt-get install -y ca-certificates curl && rm -rf /var/lib/apt/lists/*

# Download the real PicoClaw binary from GitHub releases
RUN curl -fsSL -o /usr/local/bin/picoclaw \
    "https://github.com/sipeed/picoclaw/releases/download/v0.0.1/picoclaw-linux-amd64" && \
    chmod +x /usr/local/bin/picoclaw

RUN mkdir -p /root/.picoclaw/workspace/memory /root/.picoclaw/workspace/skills /root/.picoclaw/sessions

ENTRYPOINT ["/usr/local/bin/picoclaw"]
CMD ["gateway"]
