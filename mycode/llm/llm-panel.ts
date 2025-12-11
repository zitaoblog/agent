import { Button, Container, Label, TextAreaInput, TextInput } from '@playcanvas/pcui';
import { Vec3 } from 'playcanvas';

import { Events } from '../../src/events';

class LLMPanel extends Container {
    constructor(events: Events, args = {}) {
        args = { ...args, id: 'llm-panel' };
        super(args);

        const header = new Label({
            id: 'llm-header',
            text: '大模型'
        });

        const messages = new TextAreaInput({
            id: 'llm-messages',
            readOnly: true,
            placeholder: '对话内容将在此显示'
        });

        const input = new TextInput({
            id: 'llm-input',
            placeholder: '输入消息...'
        });

        const send = new Button({
            id: 'llm-send',
            text: '发送'
        });

        const graph = new TextAreaInput({ id: 'llm-graph', placeholder: '在此粘贴场景图 JSON（或加载示例）' });
        const loadExample = new Button({ id: 'llm-load-example', text: '加载示例' });
        const toggleGraph = new Button({ id: 'llm-toggle-graph', text: '合上JSON' });
        const runQwen = new Button({ id: 'llm-run', text: '运行任务' });

        const tasksHeader = new Label({ id: 'llm-tasks-header', text: '任务模块' });
        const tasksContainer = new Container({ id: 'llm-tasks' });

        const footer = new Container({ id: 'llm-footer' });
        footer.append(input);
        footer.append(send);

        const extras = new Container({ id: 'llm-extras' });
        extras.append(loadExample);
        extras.append(toggleGraph);
        extras.append(runQwen);

        this.append(header);
        this.append(messages);
        this.append(graph);
        this.append(extras);
        this.append(footer);
        this.append(tasksHeader);
        this.append(tasksContainer);

        const appendMessage = (role: string, content: string) => {
            const prev = messages.value || '';
            messages.value = prev ? `${prev}\n[${role}] ${content}` : `[${role}] ${content}`;
            messages.dom.scrollTop = messages.dom.scrollHeight;
        };

        const setBusy = (busy: boolean) => {
            input.enabled = !busy;
            send.enabled = !busy;
            runQwen.enabled = !busy;
            loadExample.enabled = !busy;
            header.text = busy ? '大模型（运行中）' : '大模型';
        };

        events.function('llm.appendMessage', (role: string, content: string) => {
            appendMessage(role, content);
        });

        send.on('click', async () => {
            const text = input.value?.trim();
            if (!text) return;
            appendMessage('我', text);
            input.value = '';
            let graphJson: any = undefined;
            const gtxt = graph.value?.trim();
            if (gtxt) {
                try {
                    graphJson = JSON.parse(gtxt);
                } catch {
                    appendMessage('系统', '场景图 JSON 解析失败');
                    return;
                }
            }
            setBusy(true);
            try {
                const reply = await events.invoke('llm.qwenPlusProxy', { graphJson, userText: text });
                const replyText = typeof reply === 'string' ? reply : JSON.stringify(reply);
                appendMessage('LLM', replyText);

                // try parse tasks from reply
                try {
                    const parseReply = (r: any) => {
                        if (typeof r === 'string') {
                            try { return JSON.parse(r); } catch {}
                            const start = r.indexOf('{');
                            const end = r.lastIndexOf('}');
                            if (start !== -1 && end !== -1) {
                                const sub = r.slice(start, end + 1);
                                try { return JSON.parse(sub); } catch {}
                            }
                            return null;
                        }
                        return r;
                    };
                    const parsed = parseReply(reply);
                    if (Array.isArray(parsed?.tasks)) {
                        // clear previous tasks
                        while (tasksContainer.dom.firstChild) {
                            tasksContainer.dom.removeChild(tasksContainer.dom.firstChild);
                        }
                        parsed.tasks.forEach((t: any, idx: number) => {
                            const btn = new Button({ text: t.name || `任务${idx + 1}` });
                            btn.on('click', () => {
                                const target = t.target || t.coord || t.point;
                                if (target && typeof target.x === 'number') {
                                    const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                                    const position = pose.position;
                                    events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(target.x, target.y, target.z) }, 0);
                                    appendMessage('系统', `视角定位到 (${target.x.toFixed?.(2) ?? target.x}, ${target.y.toFixed?.(2) ?? target.y}, ${target.z.toFixed?.(2) ?? target.z})`);
                                } else if (Array.isArray(target) && target.length === 3) {
                                    const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                                    const position = pose.position;
                                    events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(target[0], target[1], target[2]) }, 0);
                                    appendMessage('系统', `视角定位到 (${target[0]}, ${target[1]}, ${target[2]})`);
                                }
                            });
                            tasksContainer.append(btn);
                        });
                    }
                } catch {}
            } finally {
                setBusy(false);
            }
        });

        loadExample.on('click', async () => {
            try {
                const apiBase = `${location.protocol}//${location.hostname}:3002`;
                const res = await fetch(`${apiBase}/api/scene_graph`);
                const json = await res.json();
                graph.value = JSON.stringify(json, null, 2);
                appendMessage('系统', '已加载示例 scene_graph.json');
            } catch (e) {
                appendMessage('系统', '加载示例失败');
            }
        });

        toggleGraph.on('click', () => {
            const hidden = !graph.hidden;
            graph.hidden = hidden;
            toggleGraph.text = hidden ? '展开JSON' : '合上JSON';
        });


        runQwen.on('click', async () => {
            let graphJson: any = undefined;
            const gtxt = graph.value?.trim();
            if (gtxt) {
                try {
                    graphJson = JSON.parse(gtxt);
                } catch {
                    appendMessage('系统', '场景图 JSON 解析失败');
                    return;
                }
            }

            appendMessage('我', '开始运行任务');
            setBusy(true);
            try {
                const reply = await events.invoke('llm.qwenPlusProxy', { graphJson, userText: input.value?.trim() || '' });
                appendMessage('LLM', typeof reply === 'string' ? reply : JSON.stringify(reply));
            } finally {
                setBusy(false);
            }
        });
    }
}

export { LLMPanel };
