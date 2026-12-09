#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
sha256sum --check --strict PARTS_SHA256SUMS.txt
archive='steelmoth-native-evaluator-linux-amd64.zip'
expected='219fc57eaa9fba878ef555bebfa3d8c3ce460ec1cf0e9b6289a256b50554c574'
if [ -e "$archive" ]; then
  printf '%s  %s\n' "$expected" "$archive" | sha256sum --check --strict -
  printf 'Verified existing %s\n' "$archive"
  exit 0
fi
temporary="$archive.partial.$$"
set -C
: > "$temporary"
trap 'rm -f -- "$temporary"' EXIT HUP INT TERM
cat -- 'steelmoth-native-evaluator-linux-amd64.zip.part00' 'steelmoth-native-evaluator-linux-amd64.zip.part01' 'steelmoth-native-evaluator-linux-amd64.zip.part02' 'steelmoth-native-evaluator-linux-amd64.zip.part03' 'steelmoth-native-evaluator-linux-amd64.zip.part04' >| "$temporary"
printf '%s  %s\n' "$expected" "$temporary" | sha256sum --check --strict -
mv --no-clobber -- "$temporary" "$archive"
[ ! -e "$temporary" ] || { printf 'Destination appeared during assembly; refusing replacement.\n' >&2; exit 1; }
trap - EXIT HUP INT TERM
printf 'Verified %s. Extract it, then run ./steelmoth-evaluator inside the extracted folder.\n' "$archive"
printf 'Draft/HOLD: physical GPU qualification and owner acceptance remain outstanding.\n'
