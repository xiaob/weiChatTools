const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// 保存已连接的设备
const clients = new Map();

wss.on('connection', (ws, req) => {
    let currentRobotId = 'Unknown';
    // 尝试从 URL 提取 robotId => /webserver/wework/xxx
    const urlParts = req.url.split('/');
    if (urlParts.length > 3) {
        currentRobotId = urlParts[3];
    }
    console.log(`[WebSocket] 有设备连接, URL: ${req.url}, 提取到设备号: ${currentRobotId}`);
    clients.set(currentRobotId, ws);

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            // 针对 WeworkMessageBean
            // 心跳
            if (data.type === 11 || data.type === 'HEART_BEAT') {
                if (data.robotId) currentRobotId = data.robotId;
                clients.set(currentRobotId, ws);
                // 给客户端回心跳
                ws.send(JSON.stringify({ type: 11, messageId: data.messageId || 'server_heartbeat' }));
            }
            // 收到消息列表
            else if (data.type === 101) {
                console.log(`[新消息] 从设备 ${currentRobotId} 收到 ${data.messageList?.length || 0} 条消息`);
            }
            // 日志上报
            else if (data.type === 301 || data.type === 302) {
                console.log(`[App日志] ${currentRobotId}: ${data.log}`);
            }
            else {
                console.log(`[未处理的类型] type: ${data.type}`);
            }

        } catch (e) {
            console.error('WebSocket Message Parse Error:', e);
        }
    });

    ws.on('close', () => {
        console.log(`[WebSocket] 设备断开: ${currentRobotId}`);
        clients.delete(currentRobotId);
    });
});

// ---------- HTTP 管理 API ---------- //

// Mock App 启动必需的接口
app.get('/appUpdate/checkUpdate', (req, res) => {
    res.json({ code: 0, msg: "success", data: null }); // 不强制更新
});

app.get('/robot/robotInfo/get', (req, res) => {
    res.json({ code: 0, msg: "success", data: {} });
});

// 查看所有在线的设备
app.get('/api/robots', (req, res) => {
    res.json({ success: true, robots: Array.from(clients.keys()) });
});

// HTTP 接口: 下发发送消息指令 (203 SEND_MESSAGE)
app.post('/api/send_message', (req, res) => {
    const { robotId, titleList, receivedContent } = req.body;
    const ws = clients.get(robotId);
    
    if (!ws) {
        return res.status(404).json({ success: false, msg: '目标机器人离线或不存在' });
    }

    // 组装发送消息的 Json，匹配 WeworkMessageListBean<WeworkMessageBean> 的格式
    const commandMessage = {
        type: 203, // SEND_MESSAGE (对应 WeworkMessageBean的type)
        titleList: titleList, // string 数组，要发给谁
        receivedContent: receivedContent, // 发送的内容
        textType: 1 // 1=PLAIN, 2=IMAGE 等等
    };

    const wrapper = {
        socketType: 2, // SOCKET_TYPE_MESSAGE_LIST = 2
        messageId: 'SERVER_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        list: [commandMessage],
        encryptType: 0
    };

    ws.send(JSON.stringify(wrapper));
    res.json({ success: true, msg: '指令已下发' });
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`\n==============================================`);
    console.log(`[WorkTool Server] 服务运行在 http://localhost:${PORT}`);
    console.log(`[WorkTool Server] 请在 App (ListenActivity) 中将 host 修改为 ws://局域网IP:${PORT}`);
    console.log(`==============================================\n`);
});
