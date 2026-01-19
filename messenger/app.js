const express = require('express');
const config = require('./config');
const app = express();
app.use(express.json());

const PAGE_ACCESS_TOKEN = config.PAGE_ACCESS_TOKEN;

// 儲存用戶最後互動時間
const userSessions = {};

// 發送訊息函數
async function sendMessage(recipientId, messageText) {
    const messageData = {
        recipient: { id: recipientId },
        message: { text: messageText }
    };

    try {
        const response = await fetch('https://graph.facebook.com/v23.0/me/messages', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${PAGE_ACCESS_TOKEN}`
            },
            body: JSON.stringify(messageData)
        });

        const result = await response.json();

        if (response.ok) {
            console.log('✅ 訊息發送成功:', messageText);
            return true;
        } else {
            console.error('❌ 發送失敗:', result);
            return false;
        }
    } catch (error) {
        console.error('❌ 發送錯誤:', error);
        return false;
    }
}

// 主動發送訊息的API端點
app.post('/send-message', async (req, res) => {
    const { userId, message } = req.body;

    console.log(`🚀 嘗試主動發送給 ${userId}: ${message}`);

    if (!userId || !message) {
        return res.status(400).json({ error: '缺少userId或message參數' });
    }

    const success = await sendMessage(userId, message);

    if (success) {
        res.json({ success: true, message: '訊息發送成功' });
    } else {
        res.status(500).json({ error: '發送失敗' });
    }
});

// 批量發送給所有活躍用戶
app.post('/broadcast', async (req, res) => {
    const { message } = req.body;

    if (!message) {
        return res.status(400).json({ error: '缺少message參數' });
    }

    const allUsers = Object.keys(userSessions);
    console.log(`📢 準備廣播給 ${allUsers.length} 位用戶: ${message}`);

    const results = [];

    for (const userId of allUsers) {
        const success = await sendMessage(userId, message);
        results.push({ userId, success });

        // 避免發送太快，每次間隔1秒
        await new Promise(resolve => setTimeout(resolve, 1000));
    }

    const successCount = results.filter(r => r.success).length;

    res.json({
        totalUsers: allUsers.length,
        successCount,
        failCount: allUsers.length - successCount,
        results
    });
});

// 定時主動發送
app.post('/schedule-message', (req, res) => {
    const { userId, message, delayMinutes } = req.body;

    if (!userId || !message || !delayMinutes) {
        return res.status(400).json({ error: '缺少必要參數' });
    }

    console.log(`⏰ 排程 ${delayMinutes} 分鐘後發送給 ${userId}`);

    setTimeout(async () => {
        const success = await sendMessage(userId, message);
        if (success) {
            console.log(`⏰ 定時訊息已發送給 ${userId}`);
        } else {
            console.log(`⏰ 定時訊息發送失敗給 ${userId}`);
        }
    }, delayMinutes * 60 * 1000);

    res.json({
        success: true,
        message: `訊息已排程，將在 ${delayMinutes} 分鐘後發送`
    });
});

// Webhook - 處理接收到的訊息
app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === config.VERIFY_TOKEN) {
        res.status(200).send(challenge);
    } else {
        res.sendStatus(403);
    }
});

app.post('/webhook', (req, res) => {
    const body = req.body;

    if (body.object === 'page') {
        body.entry.forEach((entry) => {
            if (entry.messaging) {
                entry.messaging.forEach((event) => {
                    if (event.message && !event.message.is_echo) {
                        const senderID = event.sender.id;
                        const messageText = event.message.text;

                        // 更新用戶會話
                        userSessions[senderID] = {
                            lastInteraction: Date.now(),
                            messageCount: (userSessions[senderID]?.messageCount || 0) + 1
                        };

                        console.log(`📩 收到訊息從 ${senderID}: ${messageText}`);
                        console.log(`👤 該用戶總共發過 ${userSessions[senderID].messageCount} 則訊息`);

                        // 自動回覆
                        sendMessage(senderID, `收到你的訊息：${messageText}`);
                    }
                });
            }
        });

        res.status(200).send('EVENT_RECEIVED');
    } else {
        res.sendStatus(404);
    }
});

// 查看活躍用戶列表
app.get('/active-users', (req, res) => {
    const allUsers = Object.keys(userSessions)
        .map(userId => ({
            userId,
            lastInteraction: new Date(userSessions[userId].lastInteraction),
            messageCount: userSessions[userId].messageCount
        }));

    res.json({
        totalUsers: allUsers.length,
        users: allUsers
    });
});

app.get('/', (req, res) => {
    res.send(`
    <h1>🤖 Facebook Messenger 主動發送控制台</h1>
    
    <h2>📊 目前狀態</h2>
    <p>活躍用戶數量：<span id="userCount">載入中...</span></p>
    
    <h2>💬 發送單一訊息</h2>
    <form onsubmit="sendSingle(event)">
      <input type="text" id="userId" placeholder="用戶ID" required style="width:200px"><br><br>
      <input type="text" id="message" placeholder="訊息內容" required style="width:300px"><br><br>
      <button type="submit">立即發送</button>
    </form>
    
    <h2>📢 廣播訊息</h2>
    <form onsubmit="broadcast(event)">
      <input type="text" id="broadcastMsg" placeholder="廣播內容" required style="width:300px"><br><br>
      <button type="submit">發送給所有活躍用戶</button>
    </form>
    
    <h2>⏰ 定時發送</h2>
    <form onsubmit="schedule(event)">
      <input type="text" id="scheduleUserId" placeholder="用戶ID" required style="width:200px"><br><br>
      <input type="text" id="scheduleMsg" placeholder="訊息內容" required style="width:300px"><br><br>
      <input type="number" id="delayMinutes" placeholder="延遲分鐘數" required style="width:100px"><br><br>
      <button type="submit">排程發送</button>
    </form>
    
    <div id="result"></div>
    
    <script>
      // 載入活躍用戶數量
      fetch('/active-users')
        .then(r => r.json())
        .then(data => {
          document.getElementById('userCount').textContent = data.totalActive;
          console.log('活躍用戶:', data.users);
        });
      
      function sendSingle(e) {
        e.preventDefault();
        const userId = document.getElementById('userId').value;
        const message = document.getElementById('message').value;
        
        fetch('/send-message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, message })
        })
        .then(r => r.json())
        .then(data => {
          document.getElementById('result').innerHTML = 
            '<p style="color:green">✅ ' + JSON.stringify(data) + '</p>';
        })
        .catch(err => {
          document.getElementById('result').innerHTML = 
            '<p style="color:red">❌ ' + err.message + '</p>';
        });
      }
      
      function broadcast(e) {
        e.preventDefault();
        const message = document.getElementById('broadcastMsg').value;
        
        fetch('/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message })
        })
        .then(r => r.json())
        .then(data => {
          document.getElementById('result').innerHTML = 
            '<p style="color:blue">📢 廣播完成：' + JSON.stringify(data) + '</p>';
        });
      }
      
      function schedule(e) {
        e.preventDefault();
        const userId = document.getElementById('scheduleUserId').value;
        const message = document.getElementById('scheduleMsg').value;
        const delayMinutes = document.getElementById('delayMinutes').value;
        
        fetch('/schedule-message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, message, delayMinutes })
        })
        .then(r => r.json())
        .then(data => {
          document.getElementById('result').innerHTML = 
            '<p style="color:orange">⏰ 排程設定：' + JSON.stringify(data) + '</p>';
        });
      }
    </script>
  `);
});

// 404處理
app.use((req, res) => {
    console.log(`❌ 404: ${req.method} ${req.originalUrl}`);
    res.status(404).send(`
    <h2>404 - 頁面不存在</h2>
    <p>請求路徑: ${req.originalUrl}</p>
    <p><a href="/">返回首頁</a></p>
  `);
});

// 錯誤處理
app.use((err, req, res, next) => {
    console.error('伺服器錯誤:', err);
    res.status(500).send('內部伺服器錯誤');
});

const PORT = config.PORT;

app.listen(PORT, '0.0.0.0', () => {
    console.log('🚀 ================================');
    console.log('📡 Webhook伺服器啟動成功！');
    console.log('🌐 本地網址: http://localhost');
    console.log('🌍 外部網址: ' + config.EXTERNAL_URL);
    console.log('📋 Webhook: ' + config.EXTERNAL_URL + '/webhook');
    console.log('🔑 驗證Token: ' + config.VERIFY_TOKEN);
    console.log('⏰ 啟動時間:', new Date().toLocaleString());
    console.log('  - POST /send-message - 發送單一訊息');
    console.log('  - POST /broadcast - 廣播給所有活躍用戶');
    console.log('  - POST /schedule-message - 定時發送');
    console.log('  - GET /active-users - 查看活躍用戶');
});

// 優雅關閉
process.on('SIGINT', () => {
    console.log('\n👋 伺服器正在關閉...');
    process.exit(0);
});