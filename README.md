# 貓咪偷零食

最多四人連線的貓咪搶零食遊戲。朋友點邀請連結就能玩，不用帳號。

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/timaibot/cat-snack-heist)

## 在自己電腦執行

需要 Node.js 20 以上。

```bash
npm ci
npm start
```

打開 http://localhost:3000 。測試用 `npm test`。

## 放上網路

任何能跑 Node 並支援 WebSocket 的主機都可以。啟動指令是 `node server.js`，連接埠讀取 `PORT`。`render.yaml` 是 Render 的設定檔。

- 只能開一台：房間存在記憶體，多台之間不互通。
- 伺服器重啟時，進行中的房間會消失。
- 不需要資料庫，也不儲存玩家資料。
