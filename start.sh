#!/bin/sh
# Duck Lab launcher for macOS and Linux: ./start.sh
cd "$(dirname "$0")/lab" || exit 1

if ! command -v node >/dev/null 2>&1; then
    echo "Duck Lab needs Node.js 20.19 or newer (the LTS version): https://nodejs.org"
    exit 1
fi
node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)" || {
    echo "Your Node.js is too old for Duck Lab. Install the LTS version from https://nodejs.org"
    exit 1
}

if [ ! -d node_modules ]; then
    echo "Installing Duck Lab. This happens only the first time and takes a minute or two."
    npm install --no-fund --no-audit || exit 1
fi

echo "Starting Duck Lab. Your browser will open by itself. Press Ctrl+C here to stop it."
exec npm run dev -- --open
