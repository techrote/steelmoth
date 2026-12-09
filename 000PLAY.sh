#!/bin/sh
# Standalone native evaluator. No compiler or interpreter package is needed.
set -eu
STEELMOTH_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$STEELMOTH_DIR"
if [ ! -x ./steelmoth-evaluator ]; then
  printf '%s\n' 'Extract the complete Linux evaluator ZIP and preserve executable permissions.' >&2
  exit 1
fi
exec ./steelmoth-evaluator -backend webgpu
