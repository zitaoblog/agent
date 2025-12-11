const http = require('http');
const fs = require('fs');
const path = require('path');

const ENV_PATH = path.join(process.cwd(), 'server', '.env');
let API_KEY = process.env.QWEN_API_KEY || null;

const parseEnv = (text) => {
    const obj = {};
    text.split(/\r?\n/).forEach((line) => {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (m) obj[m[1]] = m[2];
    });
    return obj;
};

const loadEnv = () => {
    try {
        const txt = fs.readFileSync(ENV_PATH, 'utf8');
        const env = parseEnv(txt);
        if (env.QWEN_API_KEY) API_KEY = env.QWEN_API_KEY.trim();
    } catch (_) {}
};

const saveEnv = () => {
    try {
        const content = `QWEN_API_KEY=${API_KEY || ''}\n`;
        fs.writeFileSync(ENV_PATH, content, { encoding: 'utf8' });
    } catch (_) {}
};

const send = (res, status, data, headers = {}) => {
    const body = typeof data === 'string' ? data : JSON.stringify(data);
    res.writeHead(status, Object.assign({
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS'
    }, headers));
    res.end(body);
};

const getBody = (req) => new Promise((resolve) => {
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => {
        try { resolve(JSON.parse(data || '{}')); } catch (_) { resolve({}); }
    });
});

loadEnv();

const server = http.createServer(async (req, res) => {
    const { method, url } = req;

    if (method === 'OPTIONS') return send(res, 200, {});

    if (url === '/api/key' && method === 'PUT') {
        const body = await getBody(req);
        if (typeof body.apiKey !== 'string' || !body.apiKey.trim()) {
            return send(res, 400, { error: 'apiKey missing' });
        }
        API_KEY = body.apiKey.trim();
        saveEnv();
        return send(res, 200, { ok: true });
    }

    if (url === '/api/qwen' && method === 'POST') {
        if (!API_KEY) return send(res, 401, { error: 'apiKey not set on server' });
        const body = await getBody(req);
        try {
            const messages = [
                { role: 'system', content: '你是机器人任务规划助手。只返回JSON，不要任何文本或标点。格式为 {"tasks":[{"name":"任务名","target":{"x":0,"y":0,"z":0}}]}。从用户输入、selected_points与scene_graph中提取目标坐标，确保每个任务包含name与三维target坐标。' },
                { role: 'user', content: JSON.stringify({ prompt: body.userText || '', selected_points: body.selected_points || [], scene_graph: body.scene_graph || null }) }
            ];

            const response = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${API_KEY}`
                },
                body: JSON.stringify({ model: 'qwen-plus', messages })
            });

            if (!response.ok) {
                const txt = await response.text();
                return send(res, response.status, { error: `HTTP ${response.status}`, detail: txt });
            }
            const data = await response.json();
            const msg = data?.choices?.[0]?.message?.content || data;
            return send(res, 200, { message: msg });
        } catch (e) {
            return send(res, 500, { error: e?.message || String(e) });
        }
    }

    if (url === '/api/scene_graph' && method === 'GET') {
        try {
            const p = path.join(process.cwd(), 'scene_graph.json');
            const txt = fs.readFileSync(p, 'utf8');
            const json = JSON.parse(txt);
            return send(res, 200, json);
        } catch (e) {
            return send(res, 500, { error: 'read/parse failed', detail: e?.message });
        }
    }

    send(res, 404, { error: 'not found' });
});

const PORT = process.env.PROXY_PORT || 3002;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Proxy server listening on http://0.0.0.0:${PORT}`);
});
