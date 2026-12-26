#!/bin/bash
# one machine: gets Blender and the public domain assets, draws its pictures, hands them back on a branch of results
K=$1; cd "$GITHUB_WORKSPACE"; source film/order.sh; T0=$(date +%s); R=/tmp/rendu; mkdir -p $R /tmp/out
{ sudo apt-get update -qq; sudo apt-get install -y -qq libxi6 libxxf86vm1 libxfixes3 libxrender1 libsm6 libxkbcommon0 libgl1 libegl1 libxkbcommon-x11-0 ffmpeg; } >/dev/null 2>&1
python3 -m pip install -q bpy==5.3.1 scipy pillow 2>&1 | tail -2
python3 film/kit/assets.py /tmp/assets ${SKY:-8k}; T1=$(date +%s); nproc; free -g | sed -n 2p; lscpu | grep "Model name"
export "${ENVS[@]}"; F=(${FRAMES[$K]}); python3 film/kit/scene.py film/data /tmp/assets /tmp/out ${F[0]} $W $H $SPP 2>&1 | grep -v "Deprec\|use_nodes\|CUEW" | tee /tmp/log.txt; T2=$(date +%s)
[ -f film/after.sh ] && bash film/after.sh /tmp/out $K
cp -r /tmp/out $R/out; tail -400 /tmp/log.txt > $R/log.txt; echo "$GITHUB_SHA" > $R/demande.txt; echo "preparation $((T1 - T0)) s, work $((T2 - T1)) s" | tee -a $R/log.txt
cd $R && git init -q -b r && git config user.name Claude && git config user.email noreply@anthropic.com && git add -A && git commit -q -m "Images"
for k in 1 2 3 4 5; do git push -q -f "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" HEAD:refs/heads/banc-res/film3d-$TAG-$K && break; sleep $((k * 3)); done
