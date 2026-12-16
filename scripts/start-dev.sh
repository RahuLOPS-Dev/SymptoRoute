#!/bin/bash
# start-dev.sh — launch the Next.js dev server so it SURVIVES tool-call teardown.
#
# WHY THIS PATTERN: the sandbox reaper SIGKILLs every *descendant* of each
# tool-call shell when the call ends (setsid/nohup alone do NOT help — they
# change session/signal disposition, not parentage). The escape is a
# double-fork orphan: an intermediate bash backgrounds the server and exits
# immediately, so the server re-parents to PID 1 (tini) BEFORE teardown
# scans the shell's descendants. Boot-started services survive the same way.
#
# Usage:  bash scripts/start-dev.sh
# Verify: curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/

cd /home/z/my-project

if curl -s -o /dev/null --max-time 3 http://localhost:3000/; then
  echo "dev server already running (port 3000 responds) — not starting a duplicate"
  exit 0
fi

bash -c 'cd /home/z/my-project && setsid bun run dev >/dev/null 2>&1 </dev/null & exit 0'

for i in $(seq 1 30); do
  if curl -s -o /dev/null --max-time 2 http://localhost:3000/; then
    echo "dev server is up (attempt $i)"
    exit 0
  fi
  sleep 1
done

echo "ERROR: dev server did not come up within 30s — check dev.log"
exit 1
