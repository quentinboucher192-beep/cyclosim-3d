#!/bin/bash
# <project> <gpx|demoN> <from> <to> <step> <quality> <name>
SP=/tmp/claude-0/s/259764356174/scratchpad
cd $SP/look && nice -n -9 node warmcast.cjs "$1" "$2" $3 $4 $5 $6 > $SP/look/out/late-$7.txt 2>&1
grep -n "LATE" $SP/look/out/late-$7.txt
grep -v "casts" $SP/look/out/late-$7.txt | grep -A3 "NEW" | cut -c1-900
