#!/bin/bash
# On the machine of the bench: puts the tools where they expect to be, runs the
# command, and hands back what it has made on a branch of its own.
SP=/tmp/claude-0/s/259764356174/scratchpad; HERE=$GITHUB_WORKSPACE; T0=$(date +%s)
cd "$HERE"; source banc/commande.sh   # ID, PROJ, DIR, ENVS, CMD
sudo mkdir -p /home/user && sudo chown "$USER" /home/user
mkdir -p /home/user/cyclosim/src $SP/snap $SP/look/out && cp -r src/main /home/user/cyclosim/src/
cp -r banc/scratch/. $SP/
ln -sfn "$HERE" "$PROJ"
[ -d node_modules/.bin ] || ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --ignore-scripts --no-audit --no-fund >/dev/null 2>&1
if [ ! -d ~/pw/node_modules/playwright ]; then mkdir -p ~/pw && (cd ~/pw && npm init -y >/dev/null && npm i --no-audit --no-fund playwright@1.63.0 >/dev/null 2>&1); fi
export NODE_PATH=$HOME/pw/node_modules
ls ~/.cache/ms-playwright 2>/dev/null | grep -q chromium_headless || node ~/pw/node_modules/playwright/cli.js install chromium-headless-shell >/dev/null 2>&1
before=$(find $SP/tiles-cache -type f 2>/dev/null | wc -l)
mkdir -p "$DIR"; cd "$DIR"; touch $SP/depart; T1=$(date +%s)
env "${ENVS[@]}" timeout 1320 "${CMD[@]}" > $SP/sortie.txt 2>&1; CODE=$?
T2=$(date +%s)
after=$(find $SP/tiles-cache -type f 2>/dev/null | wc -l)
[ $((after - before)) -gt 15 ] && echo "tuiles=$after-$ID" >> "$GITHUB_OUTPUT"
R=$SP/rendu; mkdir -p $R/fichiers; cp $SP/sortie.txt $R/sortie.txt; echo $CODE > $R/code.txt
echo "$GITHUB_SHA" > $R/demande.txt
echo "banc : préparation $((T1 - T0)) s, travail $((T2 - T1)) s" > $R/temps.txt
(cd $SP && find look/out night boards -type f -newer depart 2>/dev/null | tar cf - -T - 2>/dev/null | tar xf - -C $R/fichiers)
cd $R && git init -q -b r && git config user.name Claude && git config user.email noreply@anthropic.com && git add -A && git commit -q -m "Images du banc"
for k in 1 2 3 4; do git push -q -f "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" HEAD:refs/heads/banc-res/$ID && break; sleep $((k * 2)); done
exit 0
