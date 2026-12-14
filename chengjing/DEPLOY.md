# 部署说明

## 本地运行

```bash
# 前端
cd web
python3 -m http.server 10000

# 后端（另开一个终端）
cd server
npm install
ADMIN_KEY=改成你自己的密钥 PORT=10004 node user-server.js
```

访问 http://127.0.0.1:10000

---

## 生产部署

### 目录结构

```
/var/www/chengjing/
├── web/               静态文件（Nginx 直接提供）
└── server/            Node 服务
    ├── user-server.js
    ├── node_modules/
    └── data/          必须持久化 + 定期备份
```

### Nginx 配置

```nginx
server {
    listen 80;
    server_name your-domain.com;

    # 前端静态文件
    root /var/www/chengjing/web;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # 后端 API
    location /api/ {
        proxy_pass http://127.0.0.1:10004;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 60s;
        client_max_body_size 70m;   # 视频上传
    }

    # 用户上传的图片/视频
    location /uploads/ {
        proxy_pass http://127.0.0.1:10004;
        proxy_set_header Host $host;
    }
}
```

用 Nginx 反代后，前端不需要改任何代码：
`account.js` 和 `game.js` 里的 `API_BASE` 在生产环境返回空字符串，走同源 `/api`。

### 进程守护

```ini
# /etc/systemd/system/chengjing.service
[Unit]
Description=城境 · 镇雄 服务
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/chengjing/server
Environment="PORT=10004"
Environment="ADMIN_KEY=你的密钥"
ExecStart=/usr/bin/node user-server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now chengjing
sudo systemctl status chengjing
```

---

## 数据备份

### 必须备份

```
server/data/users.json      用户账号
server/data/ledger.json     交易账本
server/data/chat.json       聊天记录
server/data/uploads/        上传的图片视频
```

### 自动备份

```bash
# /etc/cron.daily/chengjing-backup
#!/bin/bash
BACKUP_DIR=/var/backups/chengjing
DATE=$(date +%Y%m%d_%H%M%S)
mkdir -p $BACKUP_DIR
tar -czf $BACKUP_DIR/chengjing_$DATE.tar.gz \
    -C /var/www/chengjing/server data/
# 保留 30 天
find $BACKUP_DIR -name "*.tar.gz" -mtime +30 -delete
```

⚠️ **备份文件包含个人信息，不要放进公开仓库，也不要上传到网盘。**

`.gitignore` 已排除 `server/data/`，但备份时仍需注意存储位置。

---

## 环境变量

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 服务端口 | 10004 |
| `ADMIN_KEY` | 管理密钥（查看平台报表、确认商家结算）| 无（必须设置）|
| `DATA_DIR` | 数据目录 | `./data` |

**`ADMIN_KEY` 不设置的话，平台报表和结算接口会直接返回 403。**

生成方式：

```bash
openssl rand -hex 32
```

---

## 定时清理

聊天消息保留 90 天，由 `chat-service.js` 在启动时清理一次。

长期运行建议加定时任务：

```bash
# 每天凌晨 3 点重启服务（顺带触发清理）
0 3 * * * systemctl restart chengjing
```

---

## 健康检查

```bash
curl http://127.0.0.1:10004/api/health
# {"ok":true,"service":"cityrealm-user","users":3,"uptime":3600}
```

可接入监控系统（UptimeRobot / Prometheus）。

---

## 端口

| 端口 | 服务 |
|---|---|
| 10000 | 前端静态文件（开发）|
| 10004 | 后端 API |

生产环境前端由 Nginx 提供（80/443），只有后端需要 Node 进程。

---

## 升级流程

```bash
cd /var/www/chengjing
git pull
cd server
npm install          # 依赖有变化时才需要
sudo systemctl restart chengjing

# 前端是纯静态，git pull 后自动生效（浏览器缓存需刷新）
```

**升级前务必先备份 `server/data/`。**

---

## 故障排查

### 服务起不来

```bash
journalctl -u chengjing -n 50
```

常见原因：
- 端口被占用：`ss -ltnp | grep 10004`
- `node_modules` 缺失：`cd server && npm install`
- 数据文件损坏：从备份恢复 `data/*.json`

### 前端页面白屏

1. 检查浏览器 Console 报错
2. 检查 `/api/health` 是否可达
3. 检查 `web/vendor/three.module.js` 是否存在

### 视频无法播放

1. 检查 `/media/demo-goods.webm` 是否存在（200）
2. Nginx 是否允许 `Accept-Ranges`（视频拖动需要）
3. 检查 `media/` 目录权限

### 消息不出现

1. 检查 `/api/chat/.../messages` 返回
2. 检查浏览器 Console 是否有 CORS 报错
3. 确认登录 token 未过期（30 天）
