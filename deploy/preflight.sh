#!/usr/bin/env bash
# Used by the deploy, right after "git pull" and "npm ci": the running site is only replaced when the new version can
# start on this server and reach the database. Otherwise the previous version is put back.
# Usage: deploy/preflight.sh <previous commit>
cd "$(dirname "$0")/../server" || exit 1
NODE_ENV=production node src/preflight.js && exit 0
echo "The new version cannot run on this server. Putting the previous one back."
git reset --keep "$1" && npm ci --omit=dev
exit 1
