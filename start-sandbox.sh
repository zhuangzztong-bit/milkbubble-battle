#!/usr/bin/env bash
# 奶泡大冒险 · WorkBuddy 沙箱启动脚本
# 适用：WorkBuddy CloudStudio 沙箱 / 任意 Linux 容器（Node >= 18，零 npm 依赖）
#
#   PORT=3000 ./start-sandbox.sh
#
# 可用环境变量：PORT（默认 3000）、HOST（默认 0.0.0.0）、NODE（指定 node 可执行文件）
set -e

cd "$(dirname "$0")"

export PORT="${PORT:-3000}"
export HOST="${HOST:-0.0.0.0}"

# 找 node：优先 $NODE，其次 PATH 里的 node，最后试几个常见安装位置
NODE_BIN="${NODE:-}"
if [ -z "$NODE_BIN" ]; then
  if command -v node >/dev/null 2>&1; then
    NODE_BIN="$(command -v node)"
  else
    for candidate in /usr/local/bin/node /usr/bin/node /opt/node/bin/node "$HOME/.nvm/versions/node"/*/bin/node; do
      if [ -x "$candidate" ]; then
        NODE_BIN="$candidate"
        break
      fi
    done
  fi
fi

if [ -z "$NODE_BIN" ]; then
  echo "[奶泡大冒险] 找不到 node，请先安装 Node.js 18+（例如：apt-get install -y nodejs 或使用 nvm）" >&2
  echo "[奶泡大冒险] 也可以用 NODE=/path/to/node ./start-sandbox.sh 指定" >&2
  exit 1
fi

NODE_VER="$("$NODE_BIN" -v 2>/dev/null || echo unknown)"
echo "[奶泡大冒险] node=$NODE_BIN ($NODE_VER) PORT=$PORT HOST=$HOST"

# 前台运行（用 nohup ./start-sandbox.sh & 或平台进程管理器托管）
exec "$NODE_BIN" server.js
