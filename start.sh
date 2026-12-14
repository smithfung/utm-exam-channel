#!/bin/zsh
# UTM 備考頻道 — 一鍵啟動（http://127.0.0.1:8799，僅本機）
#   ./start.sh --lan     另外讓同一個 Wi-Fi 的手機開 http://<這部電腦的 IP>:8799（沒有密碼；終端機會印出網址）
cd "$(dirname "$0")"
exec /usr/bin/python3 server.py "$@"
