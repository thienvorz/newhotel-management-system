#!/usr/bin/env bash
# Builds one image per variant from committed code (uncommitted changes are ignored).
set -euo pipefail
cd "$(dirname "$0")/.."
build() { git archive --format=tar "$1" Dockerfile pom.xml src | docker build -t "hre-loadtest:$2" -; }
build main main
build fix/booking-transaction fix
build experiment/no-redis-lock nolock
