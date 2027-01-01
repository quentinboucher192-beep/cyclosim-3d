#!/bin/bash
# The application on a real Android system (emulator): installed, driven through its own page.
mkdir -p vues
adb shell settings put global hide_error_dialogs 1
adb install -r essai.apk
# (the home screen of the emulator may hang while it starts, and its window covers everything)
calme() {
  for i in 1 2 3 4 5 6; do
    adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
    b=$(adb shell cat /sdcard/ui.xml | grep -o 'resource-id="android:id/aerr_wait"[^>]*' | grep -o 'bounds="[^"]*"' | grep -o '[0-9]*' | tr '\n' ' ')
    [ -z "$b" ] && return
    set -- $b; adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 )); sleep 3
  done
}
sleep 20; calme
adb shell am start -W -n app.cyclosim.telephone/.Ecran
sleep 5; calme
pid=$(adb shell pidof app.cyclosim.telephone); adb forward tcp:9333 localabstract:webview_devtools_remote_$pid
timeout 500 node mobile/essai/appareil.mjs; r=$?
adb exec-out screencap -p > vues/fin.png
adb logcat -d -s CycloSim:V AndroidRuntime:E chromium:E > vues/journal.txt
adb shell dumpsys meminfo app.cyclosim.telephone | head -30 > vues/memoire.txt
exit $r
