import { Vec3 } from 'playcanvas';
import { Events } from '../../src/events';
import { State } from '../../src/splat-state';
import { Splat } from '../../src/splat';

const initLLM = (events: Events) => {
    events.function('llm.sendMessage', (text: string) => {
        return `已收到：${text}`;
    });

    events.function('llm.selectedIndices', () => {
        const splat = events.invoke('selection') as Splat;
        if (!splat) return [];
        const state = splat.splatData.getProp('state') as Uint8Array;
        const idxs: number[] = [];
        for (let i = 0; i < state.length; ++i) {
            if (state[i] === State.selected) idxs.push(i);
        }
        return idxs;
    });

    events.function('llm.selectedPointsLocal', () => {
        const splat = events.invoke('selection') as Splat;
        if (!splat) return [];
        const idxs = events.invoke('llm.selectedIndices') as number[];
        const x = splat.splatData.getProp('x') as Float32Array;
        const y = splat.splatData.getProp('y') as Float32Array;
        const z = splat.splatData.getProp('z') as Float32Array;
        return idxs.map(i => [x[i], y[i], z[i]]);
    });

    events.function('llm.selectedPointsWorld', () => {
        const splat = events.invoke('selection') as Splat;
        if (!splat) return [];
        const idxs = events.invoke('llm.selectedIndices') as number[];
        const v = new Vec3();
        return idxs.map(i => {
            splat.calcSplatWorldPosition(i, v);
            return [v.x, v.y, v.z];
        });
    });

    events.function('llm.qwenPlus', async (payload: { apiKey: string, graphJson?: any, userText?: string }) => {
        const { apiKey, graphJson, userText } = payload || {};
        if (!apiKey) {
            return { error: '缺少 API Key' };
        }

        const points = events.invoke('llm.selectedPointsWorld') as Array<[number, number, number]>;

        const messages = [
            { role: 'system', content: '你是机器人任务规划助手。只返回JSON，不要任何文本或标点。格式为 {"tasks":[{"name":"任务名","target":{"x":0,"y":0,"z":0}}]}。从用户输入、selected_points与scene_graph中提取目标坐标，确保每个任务包含name与三维target坐标。' },
            { role: 'user', content: JSON.stringify({ prompt: userText || '', selected_points: points, scene_graph: graphJson || null }) }
        ];

        try {
            const res = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model: 'qwen-plus',
                    messages
                })
            });

            if (!res.ok) {
                const txt = await res.text();
                return { error: `HTTP ${res.status}`, detail: txt };
            }

            const data = await res.json();
            const msg = data?.choices?.[0]?.message?.content || JSON.stringify(data);
            return msg;
        } catch (e: any) {
            return { error: e?.message || String(e) };
        }
    });

    const getApiBase = () => {
        const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
        const host = location.hostname || 'localhost';
        return isHttp ? `${location.protocol}//${host}:3005` : 'http://localhost:3005';
    };

    events.function('llm.saveApiKey', async (key: string) => {
        try {
            const apiBase = getApiBase();
            const res = await fetch(`${apiBase}/api/key`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ apiKey: key })
            });
            return res.ok ? { ok: true } : { error: `HTTP ${res.status}` };
        } catch (e: any) {
            return { error: e?.message || String(e) };
        }
    });

    events.function('llm.qwenPlusProxy', async (payload: { graphJson?: any, userText?: string }) => {
        try {
            const selected_points = events.invoke('llm.selectedPointsWorld') as Array<[number, number, number]>;
            const apiBase = getApiBase();
            const res = await fetch(`${apiBase}/api/qwen`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ selected_points, scene_graph: payload?.graphJson || null, userText: payload?.userText || '' })
            });
            if (!res.ok) {
                const txt = await res.text();
                return { error: `HTTP ${res.status}`, detail: txt };
            }
            const data = await res.json();
            return data?.message ?? data;
        } catch (e: any) {
            return { error: e?.message || String(e) };
        }
    });
};

export { initLLM };
