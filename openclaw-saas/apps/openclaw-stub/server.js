const http = require('http');
const https = require('https');

const PORT = process.env.PORT || 18789;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

// In-memory configuration storage
let modelConfig = {
    provider: process.env.AI_PROVIDER || 'anthropic',
    model: process.env.AI_MODEL || 'claude-sonnet-4-20250514',
    apiKey: process.env.AI_API_KEY || '',
    temperature: 0.7,
    maxTokens: 4096
};


const AVAILABLE_MODELS = {
    anthropic: [
        { id: 'claude-opus-4.6', name: 'Claude Opus 4.6' }, // Latest (Feb 2026)
        { id: 'claude-sonnet-4.5', name: 'Claude Sonnet 4.5' },
        { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet' },
        { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus' }
    ],
    openai: [
        { id: 'gpt-5.2', name: 'GPT-5.2 Thinking' }, // Latest (Feb 2026)
        { id: 'o1', name: 'OpenAI o1' }, // Reasoning model
        { id: 'gpt-4o', name: 'GPT-4o' }, // Being retired Feb 13
        { id: 'gpt-4-turbo', name: 'GPT-4 Turbo' }
    ],
    google: [
        { id: 'gemini-2.0-pro', name: 'Gemini 2.0 Pro' }, // Latest (Feb 2025)
        { id: 'gemini-2.0-flash-thinking', name: 'Gemini 2.0 Flash Thinking' },
        { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
        { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro' }
    ],
    openrouter: [
        { id: 'anthropic/claude-opus-4.6', name: 'Claude Opus 4.6 (OpenRouter)' },
        { id: 'openai/gpt-5.2', name: 'GPT-5.2 (OpenRouter)' },
        { id: 'google/gemini-2.0-pro', name: 'Gemini 2.0 Pro' },
        { id: 'meta-llama/llama-4-405b', name: 'Llama 4 405B' } // Latest (April 2025)
    ],
    groq: [
        { id: 'llama-4-70b-versatile', name: 'Llama 4 70B' },
        { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B' },
        { id: 'mixtral-8x7b-32768', name: 'Mixtral 8x7B' }
    ]
};

// Chat history (in-memory, per session)
let chatHistory = [];

// Telegram API helper
function telegramAPI(method, data) {
    return new Promise((resolve, reject) => {
        const postData = JSON.stringify(data);
        const options = {
            hostname: 'api.telegram.org',
            path: `/bot${BOT_TOKEN}/${method}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(postData)
            }
        };

        const req = https.request(options, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(body));
                } catch (e) {
                    resolve({ ok: false, error: body });
                }
            });
        });

        req.on('error', reject);
        req.write(postData);
        req.end();
    });
}

// Handle incoming Telegram message
async function handleMessage(message) {
    const chatId = message.chat.id;
    const text = message.text || '';
    const firstName = message.from?.first_name || 'there';

    console.log(`Received message from ${firstName}: ${text}`);

    let responseText;

    if (text === '/start') {
        responseText = `👋 Hello ${firstName}!\n\nI'm your OpenClaw AI assistant. I'm currently running in demo mode.\n\nTry sending me a message and I'll echo it back!`;
    } else if (text === '/help') {
        responseText = `🤖 OpenClaw Bot Commands:\n\n/start - Start the bot\n/help - Show this help\n/status - Check bot status\n/info - Instance information\n\nOr just send me any message!`;
    } else if (text === '/status') {
        responseText = `✅ Bot Status: Online\n⏰ Uptime: ${Math.floor(process.uptime())} seconds\n💾 Memory: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`;
    } else if (text === '/info') {
        responseText = `📦 OpenClaw Instance\n\n🔹 Version: Demo Stub\n🔹 Port: ${PORT}\n🔹 Node: ${process.version}\n🔹 Platform: ${process.platform}`;
    } else {
        // Echo mode for demo
        responseText = `🔄 Echo: ${text}\n\n💡 This is a demo instance. In a full OpenClaw setup, I would use AI to respond intelligently!`;
    }

    try {
        await telegramAPI('sendMessage', {
            chat_id: chatId,
            text: responseText,
            parse_mode: 'HTML'
        });
        console.log(`Sent response to ${firstName}`);
    } catch (error) {
        console.error('Failed to send message:', error.message);
    }
}

// Polling for updates
let lastUpdateId = 0;

async function pollUpdates() {
    try {
        const result = await telegramAPI('getUpdates', {
            offset: lastUpdateId + 1,
            timeout: 30
        });

        if (result.ok && result.result) {
            for (const update of result.result) {
                lastUpdateId = update.update_id;
                if (update.message) {
                    await handleMessage(update.message);
                }
            }
        }
    } catch (error) {
        console.error('Polling error:', error.message);
    }

    // Continue polling
    setTimeout(pollUpdates, 1000);
}

// Start bot
async function startBot() {
    if (!BOT_TOKEN) {
        console.error('TELEGRAM_BOT_TOKEN not set!');
        return;
    }

    console.log('Starting Telegram bot...');

    // Get bot info
    const me = await telegramAPI('getMe', {});
    if (me.ok) {
        console.log(`Bot started: @${me.result.username} (${me.result.first_name})`);
    } else {
        console.error('Failed to get bot info:', me);
        return;
    }

    // Start polling
    pollUpdates();
}

// Parse JSON body helper
function parseBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch (e) {
                reject(new Error('Invalid JSON'));
            }
        });
        req.on('error', reject);
    });
}

// Simple AI response (demo mode - echoes with context)
function generateAIResponse(message, history) {
    // In demo mode, we simulate AI responses
    const responses = [
        `I understand you're asking about "${message.slice(0, 50)}". In a full OpenClaw setup, I would use ${modelConfig.provider}/${modelConfig.model} to provide an intelligent response.`,
        `That's an interesting point about "${message.slice(0, 30)}...". With AI integration, I could provide much more detailed insights.`,
        `Thanks for your message! Currently running in demo mode. Configure your API key to enable real AI responses.`,
        `Great question! This demo instance echoes your input. Connect a real AI provider to unlock full capabilities.`
    ];
    return responses[Math.floor(Math.random() * responses.length)];
}

// CORS headers
function setCORSHeaders(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
}

// HTTP server for health checks, web UI, and API
const server = http.createServer(async (req, res) => {
    const url = req.url;
    const method = req.method;

    // Handle CORS preflight
    setCORSHeaders(res);
    if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Health check
    if (url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'healthy', uptime: process.uptime() }));
        return;
    }

    // API: Chat endpoint
    if (url === '/api/chat' && method === 'POST') {
        try {
            const body = await parseBody(req);
            const userMessage = body.message || '';

            if (!userMessage.trim()) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Message is required' }));
                return;
            }

            // Add to history
            chatHistory.push({ role: 'user', content: userMessage, timestamp: Date.now() });

            // Generate response
            const aiResponse = generateAIResponse(userMessage, chatHistory);
            chatHistory.push({ role: 'assistant', content: aiResponse, timestamp: Date.now() });

            // Keep only last 50 messages
            if (chatHistory.length > 50) {
                chatHistory = chatHistory.slice(-50);
            }

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                response: aiResponse,
                model: `${modelConfig.provider}/${modelConfig.model}`,
                timestamp: Date.now()
            }));
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: e.message }));
        }
        return;
    }

    // API: Get chat history
    if (url === '/api/chat/history' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ history: chatHistory }));
        return;
    }

    // API: Clear chat history
    if (url === '/api/chat/clear' && method === 'POST') {
        chatHistory = [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
        return;
    }

    // API: Get config
    if (url === '/api/config' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            config: {
                ...modelConfig,
                apiKey: modelConfig.apiKey ? '***configured***' : ''
            },
            availableModels: AVAILABLE_MODELS
        }));
        return;
    }

    // API: Update config
    if (url === '/api/config' && method === 'POST') {
        try {
            const body = await parseBody(req);

            if (body.provider && AVAILABLE_MODELS[body.provider]) {
                modelConfig.provider = body.provider;
            }
            if (body.model) {
                modelConfig.model = body.model;
            }
            if (body.apiKey !== undefined) {
                modelConfig.apiKey = body.apiKey;
            }
            if (body.temperature !== undefined) {
                modelConfig.temperature = Math.max(0, Math.min(2, parseFloat(body.temperature) || 0.7));
            }
            if (body.maxTokens !== undefined) {
                modelConfig.maxTokens = Math.max(100, Math.min(32000, parseInt(body.maxTokens) || 4096));
            }

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                config: {
                    ...modelConfig,
                    apiKey: modelConfig.apiKey ? '***configured***' : ''
                }
            }));
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: e.message }));
        }
        return;
    }

    // API: Get available models
    if (url === '/api/models' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: AVAILABLE_MODELS }));
        return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`
<!DOCTYPE html>
<html>
<head>
    <title>OpenClaw Instance</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
            color: #fff;
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            margin: 0;
        }
        .container {
            text-align: center;
            padding: 40px;
            background: rgba(255,255,255,0.1);
            border-radius: 16px;
            backdrop-filter: blur(10px);
            max-width: 500px;
        }
        h1 { color: #00d4ff; margin-bottom: 10px; }
        .status { 
            display: inline-block;
            background: #00c853;
            color: #fff;
            padding: 8px 16px;
            border-radius: 20px;
            font-size: 14px;
            margin: 20px 0;
        }
        .info {
            background: rgba(0,0,0,0.3);
            padding: 20px;
            border-radius: 8px;
            margin-top: 20px;
            text-align: left;
        }
        .info p { margin: 8px 0; color: #ccc; }
        .info strong { color: #00d4ff; }
        .commands {
            background: rgba(0,0,0,0.3);
            padding: 16px;
            border-radius: 8px;
            margin-top: 16px;
            text-align: left;
            font-size: 14px;
        }
        .commands code { 
            background: #0f0f23;
            padding: 2px 6px;
            border-radius: 4px;
            color: #4cc9f0;
        }
    </style>
</head>
<body>
    <div class="container">
        <h1>🤖 OpenClaw Instance</h1>
        <p>Your AI-powered Telegram bot is running</p>
        <div class="status">✅ Online & Connected</div>
        <div class="info">
            <p><strong>Bot Token:</strong> ${BOT_TOKEN ? BOT_TOKEN.slice(0, 10) + '...' + BOT_TOKEN.slice(-5) : 'Not configured'}</p>
            <p><strong>Uptime:</strong> ${Math.floor(process.uptime())} seconds</p>
            <p><strong>Started:</strong> ${new Date().toISOString()}</p>
        </div>
        <div class="commands">
            <p><strong>Available Commands:</strong></p>
            <p><code>/start</code> - Start the bot</p>
            <p><code>/help</code> - Show help</p>
            <p><code>/status</code> - Check status</p>
            <p><code>/info</code> - Instance info</p>
        </div>
    </div>
</body>
</html>
    `);
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`OpenClaw web server running on port ${PORT}`);
    startBot();
});
