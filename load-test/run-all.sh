#!/usr/bin/env bash
# Full campaign (about 50 min). Runs are strictly sequential and the two variants are
# interleaved (A BB AA B) so slow drift such as laptop heat does not favour one of them.
cd "$(dirname "$0")"
WARMUP_SECONDS=20 node run.mjs expiry fix 1,2,3 || echo "RUN FAILED expiry"
node run.mjs contention,load fix 1      || echo "RUN FAILED fix 1"
node run.mjs contention,load nolock 1,2 || echo "RUN FAILED nolock 1,2"
node run.mjs contention,load fix 2,3    || echo "RUN FAILED fix 2,3"
node run.mjs contention,load nolock 3   || echo "RUN FAILED nolock 3"
node environment.mjs > /dev/null || echo "RUN FAILED environment"
node summarize.mjs
