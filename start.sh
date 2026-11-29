#!/bin/sh
# Duck Lab launcher for Linux and macOS: ./start.sh (or: bash start.sh)
cd "$(dirname "$0")/lab" || exit 1

node_help() {
    echo "  On Ubuntu:  sudo snap install node --classic"
    echo "              (Ubuntu's own \"apt install nodejs\" is too old: if you used it, run"
    echo "              sudo apt remove nodejs  first, then the snap command)"
    echo "  On a Mac:   the LTS version from https://nodejs.org"
}

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "Duck Lab needs Node.js 20.19 or newer, with npm. To install it:"
    node_help
    exit 1
fi
node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)" || {
    echo "Your Node.js ($(node --version)) is too old for Duck Lab. To get a newer one:"
    node_help
    exit 1
}

# Install when package-lock.json differs from the last complete install: the
# first start, an interrupted install, or a "git pull" that changed the
# packages. npm ci never rewrites the lock file, so later pulls stay clean.
if ! cmp -s package-lock.json node_modules/.duck-lab-lock; then
    echo "Installing Duck Lab. The first time takes a minute or two."
    npm ci --no-fund --no-audit || exit 1
    cp package-lock.json node_modules/.duck-lab-lock
fi

echo "Starting Duck Lab. Your browser will open by itself. Press Ctrl+C here to stop it."
exec npm run dev -- --open
