#!/bin/sh
# Runs the given Chrome test files (or all of them) side by side and prints a short report.
cd "$(dirname "$0")/.." && mkdir -p tmp && rm -f tmp/out-*
[ $# -eq 0 ] && set -- $(cd tests/chrome && ls *.test.js | sed 's/.test.js//')
for n in "$@"; do node --test --test-timeout=45000 "tests/chrome/$n.test.js" > "tmp/out-$n" 2>&1 & done; wait
for n in "$@"; do echo "== $n: $(grep -c '^✔' tmp/out-$n) passed"; sed -n '/failing tests/,$p' "tmp/out-$n" | grep -vE "^      at (process|async Test|async start|run |Test)|^$|failing tests|^test at" | cut -c1-300 | head -${LINES_EACH:-45}; done
