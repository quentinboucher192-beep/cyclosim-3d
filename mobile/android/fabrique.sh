#!/bin/bash
# The .apk without gradle: fabrique.sh <folder of the pages> <version> <out.apk> (unsigned, aligned)
# Needs ANDROID_HOME (platforms, build-tools) and a JDK.
set -euo pipefail
ici=$(cd "$(dirname "$0")" && pwd); www=$(cd "$1" && pwd); v=$2; out=$(realpath -m "$3")
T=$(ls -d "$ANDROID_HOME"/build-tools/3[4-9]* | sort -V | tail -1); P=$(ls -d "$ANDROID_HOME"/platforms/android-3[5-9]* | grep -E 'android-[0-9]+$' | sort -V | tail -1)/android.jar
IFS=. read -r a b c <<< "$v"; code=$((a * 1000000 + b * 1000 + c))
w=$(mktemp -d); mkdir -p "$w/cls" "$w/assets"; cp -r "$www" "$w/assets/www"
"$T/aapt2" compile --dir "$ici/res" -o "$w/res.zip"
"$T/aapt2" link -o "$w/a.apk" -I "$P" --manifest "$ici/AndroidManifest.xml" --min-sdk-version 26 --target-sdk-version 35 --version-code "$code" --version-name "$v" ${DEBUG:+--debug-mode} -A "$w/assets" "$w/res.zip"
javac -Xlint:-options -source 11 -target 11 -classpath "$P" -d "$w/cls" "$ici"/java/app/cyclosim/telephone/*.java
"$T/d8" --release --min-api 26 --lib "$P" --output "$w" $(find "$w/cls" -name '*.class')
(cd "$w" && zip -q a.apk classes.dex)
"$T/zipalign" -f -p 4 "$w/a.apk" "$out"
rm -r "$w"; ls -l "$out"
