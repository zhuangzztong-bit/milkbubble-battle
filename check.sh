#!/usr/bin/env bash
# 奶泡大冒险 · 自检脚本
# ============================================================
# 1) 后台启动 server.js（默认 127.0.0.1:3000）
# 2) curl /health、静态文件、MIME、404
# 3) 跑 check-ws.js（两个玩家互发消息、relay/peer/full、心跳、分片、子路径）
# 4) 退出码 0 = 全部通过，1 = 有失败
#
# 用法：
#   bash check.sh
#   PORT=3001 bash check.sh
#   NODE=/path/to/node bash check.sh
set -u

cd "$(dirname "$0")"

PORT="${PORT:-3000}"
HOST="${HOST:-127.0.0.1}"
BASE="http://127.0.0.1:${PORT}"

PASS=0
FAIL=0
SRV_PID=""
LOG_FILE=""

pass() { PASS=$((PASS + 1)); echo "PASS  $1"; }
fail() {
  FAIL=$((FAIL + 1))
  echo "FAIL  $1"
}

# ---- 找 node ----------------------------------------------------------------
NODE_BIN="${NODE:-}"
if [ -z "$NODE_BIN" ] && command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
fi
if [ -z "$NODE_BIN" ]; then
  for candidate in /usr/local/bin/node /usr/bin/node /opt/node/bin/node "$HOME/.nvm/versions/node"/*/bin/node; do
    if [ -x "$candidate" ]; then
      NODE_BIN="$candidate"
      break
    fi
  done
fi
if [ -z "$NODE_BIN" ]; then
  echo "找不到 node，请安装 Node 18+，或用 NODE=/path/to/node bash check.sh 指定" >&2
  exit 1
fi

cleanup() {
  if [ -n "$SRV_PID" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null || true
    i=0
    while [ "$i" -lt 20 ] && kill -0 "$SRV_PID" 2>/dev/null; do
      sleep 0.1
      i=$((i + 1))
    done
    kill -9 "$SRV_PID" 2>/dev/null || true
  fi
  [ -n "$LOG_FILE" ] && [ -f "$LOG_FILE" ] && rm -f "$LOG_FILE"
  return 0
}
trap cleanup EXIT INT TERM

curl_get() {
  # $1 = path, 输出响应体；失败时输出空
  curl -fsS --max-time 5 --noproxy '*' "${BASE}$1" 2>/dev/null || true
}

curl_code() {
  # $1 = path, 输出 HTTP 状态码（失败 000）
  curl -s --max-time 5 --noproxy '*' -o /dev/null -w '%{http_code}' "${BASE}$1" 2>/dev/null || echo 000
}

check_status() {
  # $1 = path, $2 = 期望状态码
  local code
  code="$(curl_code "$1")"
  if [ "$code" = "$2" ]; then
    pass "静态 $1 → HTTP $code"
  else
    fail "静态 $1 → HTTP $code（期望 $2）"
  fi
}

# ---- 启动服务器（端口上已有本服务在跑则直接复用） --------------------------
LOG_FILE="$(mktemp 2>/dev/null || echo "./.check-server.$$.log")"
READY=0
SRV_PID=""

if curl -fsS --max-time 1 --noproxy '*' "${BASE}/health" >/dev/null 2>&1; then
  READY=1
  echo "检测到 ${BASE} 已有服务在运行，直接复用它做检查（不重复启动）"
else
  echo "启动服务器：PORT=$PORT HOST=$HOST node=$NODE_BIN"
  PORT="$PORT" HOST="$HOST" "$NODE_BIN" server.js >"$LOG_FILE" 2>&1 &
  SRV_PID=$!

  i=0
  while [ "$i" -lt 50 ]; do
    if curl -fsS --max-time 1 --noproxy '*' "${BASE}/health" >/dev/null 2>&1; then
      READY=1
      break
    fi
    if ! kill -0 "$SRV_PID" 2>/dev/null; then
      break
    fi
    sleep 0.2
    i=$((i + 1))
  done
fi

if [ "$READY" != "1" ]; then
  fail "服务器启动/健康检查失败（${BASE}/health 无响应）"
  echo "----- 服务器日志 -----"
  cat "$LOG_FILE" 2>/dev/null || true
  echo "----------------------"
  echo "结果：${PASS} 项通过，${FAIL} 项失败"
  exit 1
fi
pass "服务器已启动（${BASE}）"

# ---- /health ---------------------------------------------------------------
HEALTH="$(curl_get /health)"
if echo "$HEALTH" | grep -q '"ok":true'; then
  pass "GET /health → $HEALTH"
else
  fail "GET /health 返回异常：$HEALTH"
fi
if echo "$HEALTH" | grep -q '"rooms"' && echo "$HEALTH" | grep -q '"players"' && echo "$HEALTH" | grep -q '"uptime"'; then
  pass "GET /health 字段齐全（ok/rooms/players/uptime）"
else
  fail "GET /health 缺少字段：$HEALTH"
fi

# ---- 静态资源 --------------------------------------------------------------
check_status /js/net.js 200
check_status /g/milkbubble/js/net.js 200
check_status /__definitely_missing__.js 404

CT="$(curl -sI --max-time 5 --noproxy '*' "${BASE}/js/net.js" 2>/dev/null | tr -d '\r' | grep -i '^content-type:' | head -n1)"
if echo "$CT" | grep -qi 'javascript'; then
  pass "net.js Content-Type → ${CT#content-type: }"
else
  fail "net.js Content-Type 不正确：${CT:-<空>}"
fi

if [ -f "web/index.html" ]; then
  check_status / 200
else
  echo "SKIP  web/index.html 不存在（前端还没就位），/ 返回 404 属正常"
  check_status / 404
fi

if [ -f "web/vendor/phaser.min.js" ]; then
  check_status /vendor/phaser.min.js 200
else
  echo "SKIP  web/vendor/phaser.min.js 不存在"
fi

# ---- 联机协议测试 ----------------------------------------------------------
echo "----------------------------------------------------------------"
echo "运行 check-ws.js（纯 Node WebSocket 客户端，模拟两个玩家）..."
echo "----------------------------------------------------------------"
if "$NODE_BIN" check-ws.js; then
  pass "check-ws.js 联机协议测试"
else
  fail "check-ws.js 联机协议测试"
fi

# ---- 汇总 ------------------------------------------------------------------
echo "----------------------------------------------------------------"
echo "自检结果：${PASS} 项通过，${FAIL} 项失败"
if [ "$FAIL" -ne 0 ]; then
  echo "----- 服务器日志（末尾 60 行） -----"
  tail -n 60 "$LOG_FILE" 2>/dev/null || true
  echo "----------------------------------"
  exit 1
fi
echo "全部通过 ✅"
exit 0
