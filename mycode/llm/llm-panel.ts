import { Button, Container, Label, TextAreaInput, TextInput } from '@playcanvas/pcui';
import { Vec3 } from 'playcanvas';
import { ElementType } from '../../src/element';
import { Splat } from '../../src/splat';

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

        (input.dom as HTMLElement).addEventListener('keydown', (e: KeyboardEvent) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                const val = input.value?.trim();
                if (val) {
                    e.preventDefault();
                    (send.dom as HTMLElement).click();
                }
            }
        });

        const extras = new Container({ id: 'llm-extras' });
        const highlightGraph = new Button({ id: 'llm-highlight-graph', text: '高亮JSON物体' });
        extras.append(loadExample);
        extras.append(toggleGraph);
        extras.append(runQwen);
        extras.append(highlightGraph);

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

        let highlightTimer: number | null = null;
        let highlightPts: Array<[number, number, number]> = [];
        let highlightIdx = 0;

        let blinkTimer: number | null = null;
        let blinkSplat: Splat | null = null;

        const startBlink = (s: Splat) => {
            blinkSplat = s;
            if (!blinkTimer) {
                blinkTimer = window.setInterval(() => {
                    if (!blinkSplat) return;
                    const t = performance.now();
                    const a = 0.5 + 0.5 * Math.sin(t * 0.006283);
                    blinkSplat.selectionAlpha = a;
                    const scene = (window as any).scene;
                    if (scene) scene.forceRender = true;
                }, 50);
            }
        };

        const stopBlink = () => {
            if (blinkTimer) {
                clearInterval(blinkTimer);
                blinkTimer = null;
            }
            blinkSplat = null;
        };

        const selectRectAround = (tx: number, ty: number, tz: number, sizePx = 64) => {
            const scene = (window as any).scene;
            if (!scene) return;
            const p = new Vec3(tx, ty, tz);
            const s = new Vec3();
            scene.camera.worldToScreen(p, s);
            const { width, height } = scene.targetSize;
            const dx = sizePx / width;
            const dy = sizePx / height;
            scene.events.fire('select.rect', 'set', { start: { x: s.x - dx, y: s.y - dy }, end: { x: s.x + dx, y: s.y + dy } });
        };

        const adaptCenter = (x: number, y: number, z: number): [number, number, number] => {
            // 根据你的反馈：X/Y 取负，Z 保持；不处理旋转
            return [-x, -y, z];
        };

        const selectBoundOfSplat = (splat: Splat) => {
            const scene = (window as any).scene;
            if (!scene || !splat) return;
            const bound = splat.worldBound;
            if (!bound) return;
            const c = bound.center;
            const he = bound.halfExtents;
            scene.events.fire('select.byBox', 'set', [c.x, c.y, c.z, he.x * 2, he.y * 2, he.z * 2]);
        };

        const selectNearestTo = (tx: number, ty: number, tz: number, meta?: { id?: string | number, category?: string, name?: string, center?: [number, number, number] }) => {
            const scene = (window as any).scene;
            if (!scene) return;

            const target = new Vec3(tx, ty, tz);
            const tmp = new Vec3();
            let nearest: Splat | null = null;
            let dmin = Infinity;

            const splats = scene.getElementsByType(ElementType.splat) as Splat[];
            for (let i = 0; i < splats.length; i++) {
                const s = splats[i];
                if (!s.visible) continue;
                const c = s.worldBound.center;
                const d = tmp.sub2(c, target).length();
                if (d < dmin) {
                    dmin = d;
                    nearest = s;
                }
            }

            if (nearest) {
                events.fire('selection', nearest);
                selectRectAround(tx, ty, tz, 64);
                if (meta && (meta.id !== undefined || meta.category !== undefined)) {
                    const cx = meta.center ? meta.center[0] : tx;
                    const cy = meta.center ? meta.center[1] : ty;
                    const cz = meta.center ? meta.center[2] : tz;
                    appendMessage('系统', `高亮对象: id=${meta.id ?? '-'} category=${meta.category ?? '-'} center=(${cx.toFixed(6)}, ${cy.toFixed(6)}, ${cz.toFixed(6)})`);
                } else {
                    appendMessage('系统', `高亮对象: center=(${tx.toFixed(6)}, ${ty.toFixed(6)}, ${tz.toFixed(6)})`);
                }
                startBlink(nearest);
            }
        };

        let thinkingTimer: number | null = null;
        const setBusy = (busy: boolean) => {
            input.enabled = !busy;
            send.enabled = !busy;
            runQwen.enabled = !busy;
            loadExample.enabled = !busy;
            if (busy) {
                if (!thinkingTimer) {
                    let dots = 0;
                    thinkingTimer = window.setInterval(() => {
                        dots = (dots + 1) % 4;
                        header.text = `大模型（思考中${'.'.repeat(dots)}）`;
                    }, 400);
                }
            } else {
                if (thinkingTimer) {
                    clearInterval(thinkingTimer);
                    thinkingTimer = null;
                }
                header.text = '大模型';
            }
        };

        events.function('llm.appendMessage', (role: string, content: string) => {
            appendMessage(role, content);
        });

        const extractTargets = (root: any) => {
            const items: Array<{ pos: [number, number, number], id?: string | number, category?: string, name?: string }> = [];
            const isVec3 = (a: any): a is [number, number, number] => Array.isArray(a) && a.length === 3 && typeof a[0] === 'number' && typeof a[1] === 'number' && typeof a[2] === 'number';
            const visitObj = (obj: any) => {
                if (!obj || typeof obj !== 'object') return;
                const c = (obj as any).center;
                if (isVec3(c)) {
                    items.push({ pos: [c[0], c[1], c[2]], id: (obj as any).id, category: (obj as any).category, name: (obj as any).name });
                }
                const childKeys = ['children', 'nodes', 'objects', 'items', 'elements', 'list'];
                for (let i = 0; i < childKeys.length; i++) {
                    const arr = (obj as any)[childKeys[i]];
                    if (Array.isArray(arr)) {
                        for (let j = 0; j < arr.length; j++) visitObj(arr[j]);
                    }
                }
                for (const key in obj) {
                    const val = (obj as any)[key];
                    if (val && typeof val === 'object' && !Array.isArray(val)) visitObj(val);
                }
            };
            if (Array.isArray(root)) {
                for (let i = 0; i < root.length; i++) visitObj(root[i]);
            } else {
                visitObj(root);
            }
            const seenId = new Set<string | number>();
            const seenPos = new Set<string>();
            const out: Array<{ pos: [number, number, number], id?: string | number, category?: string, name?: string }> = [];
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                if (it.id !== undefined && it.id !== null) {
                    if (seenId.has(it.id)) continue;
                    seenId.add(it.id);
                    out.push(it);
                } else {
                    const p = it.pos;
                    const k = `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)},${Math.round(p[2] * 1000)}`;
                    if (seenPos.has(k)) continue;
                    seenPos.add(k);
                    out.push(it);
                }
            }
            return out;
        };

        // Shared function for streaming and hiding JSON
        const streamLLM = async (text: string, graphJson: any): Promise<string> => {
            const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
            const host = location.hostname || 'localhost';
            const apiBase = isHttp ? `${location.protocol}//${host}:3005` : 'http://localhost:3005';
            
            const response = await fetch(`${apiBase}/api/qwen`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scene_graph: graphJson, userText: text })
            });

            if (!response.ok) throw new Error(response.statusText);
            if (!response.body) throw new Error('No response body');

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let fullText = '';
            let displayedText = '';
            
            const prev = messages.value || '';
            messages.value = prev ? `${prev}\n[LLM] ` : `[LLM] `;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                const chunk = decoder.decode(value, { stream: true });
                fullText += chunk;
                
                // Hide JSON logic
                const jsonMarkerIndex = fullText.indexOf('```json');
                if (jsonMarkerIndex !== -1) {
                    const newDisplay = fullText.substring(0, jsonMarkerIndex);
                    if (newDisplay.length > displayedText.length) {
                        displayedText = newDisplay;
                        messages.value = (prev ? `${prev}\n[LLM] ` : `[LLM] `) + displayedText;
                    }
                } else {
                    displayedText = fullText;
                    messages.value += chunk;
                }
                messages.dom.scrollTop = messages.dom.scrollHeight;
            }
            
            if (!displayedText.trim()) {
                 messages.value += '任务规划完成。';
            }
            return fullText;
        };

        const parseReply = (r: string) => {
            const jsonStart = r.indexOf('```json');
            const jsonEnd = r.lastIndexOf('```');
            if (jsonStart !== -1 && jsonEnd > jsonStart) {
                const jsonStr = r.substring(jsonStart + 7, jsonEnd).trim();
                try { return JSON.parse(jsonStr); } catch {}
            }
            // fallback
            const start = r.indexOf('{');
            const end = r.lastIndexOf('}');
            if (start !== -1 && end !== -1) {
                const sub = r.slice(start, end + 1);
                try { return JSON.parse(sub); } catch {}
            }
            return null;
        };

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
                const reply = await streamLLM(text, graphJson);
                const parsed = parseReply(reply);
                
                if (parsed?.mode === 'qa' && parsed?.qa) {
                    while (tasksContainer.dom.firstChild) {
                        tasksContainer.dom.removeChild(tasksContainer.dom.firstChild);
                    }
                    const qa: any = parsed.qa;
                    const objs: any[] = Array.isArray(qa.objects) ? qa.objects : [];
                    if (objs.length) {
                        objs.forEach((obj: any, idx: number) => {
                            const name = obj.name || `对象${idx + 1}`;
                            const count = typeof obj.count === 'number' ? obj.count : (Array.isArray(obj.centers) ? obj.centers.length : 0);
                            const btn = new Button({ text: `高亮 ${name}（${count}）` });
                            btn.on('click', () => {
                                const centers: any[] = Array.isArray(obj.centers) ? obj.centers : [];
                                let i = 0;
                                const go = () => {
                                    if (i >= centers.length) {
                                        appendMessage('系统', `${name}高亮完成`);
                                        return;
                                    }
                                    const c = centers[i];
                                    if (Array.isArray(c) && c.length === 3) {
                                        const cc: [number, number, number] = [c[0], c[1], c[2]];
                                        const pa = adaptCenter(cc[0], cc[1], cc[2]);
                                        const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                                        const position = pose.position;
                                        events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                                        requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { name, center: cc }); });
                                    }
                                    i++;
                                    if (i < centers.length) setTimeout(go, 900); else appendMessage('系统', `${name}高亮完成`);
                                };
                                if (centers.length > 0) {
                                    appendMessage('系统', `开始高亮 ${name} 共 ${centers.length} 个中心`);
                                    go();
                                } else {
                                    appendMessage('系统', `${name} 无中心坐标`);
                                }
                            });
                            tasksContainer.append(btn);
                        });
                    }
                } else if (Array.isArray(parsed?.tasks)) {
                    // clear previous tasks
                    while (tasksContainer.dom.firstChild) {
                        tasksContainer.dom.removeChild(tasksContainer.dom.firstChild);
                    }

                    const first = parsed.tasks[0];
                    const ft = first?.target || first?.coord || first?.point;
                    if (ft && typeof ft.x === 'number') {
                        const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                        const position = pose.position;
                        const pa = adaptCenter(ft.x, ft.y, ft.z);
                        events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                        requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: first?.id, category: first?.category, name: first?.name, center: [ft.x, ft.y, ft.z] }); });
                        appendMessage('系统', `已高亮任务对象 (${ft.x.toFixed?.(2) ?? ft.x}, ${ft.y.toFixed?.(2) ?? ft.y}, ${ft.z.toFixed?.(2) ?? ft.z})`);
                    } else if (Array.isArray(ft) && ft.length === 3) {
                        const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                        const position = pose.position;
                        const pa = adaptCenter(ft[0], ft[1], ft[2]);
                        events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                        requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: first?.id, category: first?.category, name: first?.name, center: [ft[0], ft[1], ft[2]] }); });
                        appendMessage('系统', `已高亮任务对象 (${ft[0]}, ${ft[1]}, ${ft[2]})`);
                    }

                    parsed.tasks.forEach((t: any, idx: number) => {
                        const label = t.name || `任务${idx + 1}`;
                        const extra = [t.category, t.id].filter(v => v !== undefined && v !== null && v !== '').join(' | ');
                        const text = extra ? `${label} (${extra})` : label;
                        const btn = new Button({ text });
                        btn.on('click', () => {
                            const target = t.target || t.coord || t.point;
                            if (target && typeof target.x === 'number') {
                                const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                                const position = pose.position;
                                const pa = adaptCenter(target.x, target.y, target.z);
                                events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                                appendMessage('系统', `视角定位到 (${target.x.toFixed?.(2) ?? target.x}, ${target.y.toFixed?.(2) ?? target.y}, ${target.z.toFixed?.(2) ?? target.z})`);
                                requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: t?.id, category: t?.category, name: t?.name, center: [target.x, target.y, target.z] }); });
                            } else if (Array.isArray(target) && target.length === 3) {
                                const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                                const position = pose.position;
                                const pa = adaptCenter(target[0], target[1], target[2]);
                                events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                                appendMessage('系统', `视角定位到 (${target[0]}, ${target[1]}, ${target[2]})`);
                                requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: t?.id, category: t?.category, name: t?.name, center: [target[0], target[1], target[2]] }); });
                            }
                        });
                        tasksContainer.append(btn);
                    });
                }
            } catch (err) {
                console.error(err);
                appendMessage('系统', `请求失败: ${err}`);
            } finally {
                setBusy(false);
            }
        });

        loadExample.on('click', async () => {
            try {
                const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
                const host = location.hostname || 'localhost';
                const apiBase = isHttp ? `${location.protocol}//${host}:3005` : 'http://localhost:3005';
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
                const reply = await streamLLM(input.value?.trim() || '', graphJson);
                const parsed = parseReply(reply);
                
                if (parsed?.mode === 'qa' && parsed?.qa) {
                    while (tasksContainer.dom.firstChild) {
                        tasksContainer.dom.removeChild(tasksContainer.dom.firstChild);
                    }
                    const qa: any = parsed.qa;
                    const objs: any[] = Array.isArray(qa.objects) ? qa.objects : [];
                    if (objs.length) {
                        objs.forEach((obj: any, idx: number) => {
                            const name = obj.name || `对象${idx + 1}`;
                            const count = typeof obj.count === 'number' ? obj.count : (Array.isArray(obj.centers) ? obj.centers.length : 0);
                            const btn = new Button({ text: `高亮 ${name}（${count}）` });
                            btn.on('click', () => {
                                const centers: any[] = Array.isArray(obj.centers) ? obj.centers : [];
                                let i = 0;
                                const go = () => {
                                    if (i >= centers.length) {
                                        appendMessage('系统', `${name}高亮完成`);
                                        return;
                                    }
                                    const c = centers[i];
                                    if (Array.isArray(c) && c.length === 3) {
                                        const cc: [number, number, number] = [c[0], c[1], c[2]];
                                        const pa = adaptCenter(cc[0], cc[1], cc[2]);
                                        const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                                        const position = pose.position;
                                        events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                                        requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { name, center: cc }); });
                                    }
                                    i++;
                                    if (i < centers.length) setTimeout(go, 900); else appendMessage('系统', `${name}高亮完成`);
                                };
                                if (centers.length > 0) {
                                    appendMessage('系统', `开始高亮 ${name} 共 ${centers.length} 个中心`);
                                    go();
                                } else {
                                    appendMessage('系统', `${name} 无中心坐标`);
                                }
                            });
                            tasksContainer.append(btn);
                        });
                    }
                } else if (Array.isArray(parsed?.tasks)) {
                    while (tasksContainer.dom.firstChild) {
                        tasksContainer.dom.removeChild(tasksContainer.dom.firstChild);
                    }
                    parsed.tasks.forEach((t: any, idx: number) => {
                        const label = t.name || `任务${idx + 1}`;
                        const extra = [t.category, t.id].filter(v => v !== undefined && v !== null && v !== '').join(' | ');
                        const text = extra ? `${label} (${extra})` : label;
                        const btn = new Button({ text });
                        btn.on('click', () => {
                            const target = t.target || t.coord || t.point;
                            if (target && typeof target.x === 'number') {
                                const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                                const position = pose.position;
                                const pa = adaptCenter(target.x, target.y, target.z);
                                events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                                requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: t?.id, category: t?.category, name: t?.name, center: [target.x, target.y, target.z] }); });
                            } else if (Array.isArray(target) && target.length === 3) {
                                const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                                const position = pose.position;
                                const pa = adaptCenter(target[0], target[1], target[2]);
                                events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                                requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: t?.id, category: t?.category, name: t?.name, center: [target[0], target[1], target[2]] }); });
                            }
                        });
                        tasksContainer.append(btn);
                    });

                    let i = 0;
                    const first = parsed.tasks[0];
                    const ft = first?.target || first?.coord || first?.point;
                    if (ft && typeof ft.x === 'number') {
                        const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                        const position = pose.position;
                        const pa = adaptCenter(ft.x, ft.y, ft.z);
                        events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                        requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: first?.id, category: first?.category, name: first?.name, center: [ft.x, ft.y, ft.z] }); });
                        i = 1;
                    } else if (Array.isArray(ft) && ft.length === 3) {
                        const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                        const position = pose.position;
                        const pa = adaptCenter(ft[0], ft[1], ft[2]);
                        events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                        requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: first?.id, category: first?.category, name: first?.name, center: [ft[0], ft[1], ft[2]] }); });
                        i = 1;
                    }
                    const go = () => {
                        const t = parsed.tasks[i];
                        const target = t?.target || t?.coord || t?.point;
                        if (target && typeof target.x === 'number') {
                            const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                            const position = pose.position;
                            const pa = adaptCenter(target.x, target.y, target.z);
                            events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                            requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: t?.id, category: t?.category, name: t?.name, center: [target.x, target.y, target.z] }); });
                        } else if (Array.isArray(target) && target.length === 3) {
                            const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
                            const position = pose.position;
                            const pa = adaptCenter(target[0], target[1], target[2]);
                            events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
                            requestAnimationFrame(() => { selectNearestTo(pa[0], pa[1], pa[2], { id: t?.id, category: t?.category, name: t?.name, center: [target[0], target[1], target[2]] }); });
                        }
                        i++;
                        if (i < parsed.tasks.length) {
                            setTimeout(go, 1200);
                        } else {
                            appendMessage('系统', '任务导航完成');
                        }
                    };
                    go();
                }
            } finally {
                setBusy(false);
            }
        });

        highlightGraph.on('click', async () => {
            const gtxt = graph.value?.trim();
            if (!(highlightPts.length && highlightIdx < highlightPts.length)) {
                if (!gtxt) {
                    appendMessage('系统', '请先粘贴或加载场景图 JSON');
                    return;
                }
                let json: any = null;
                try {
                    json = JSON.parse(gtxt);
                } catch {
                    appendMessage('系统', '场景图 JSON 解析失败');
                    return;
                }
                const items = extractTargets(json);
                highlightPts = items.map(it => it.pos);
                (window as any).__llmHighlightItems = items;
                highlightIdx = 0;
                if (!highlightPts.length) {
                    appendMessage('系统', '未在 JSON 中找到坐标');
                    return;
                }
                appendMessage('系统', `开始逐步高亮，共 ${highlightPts.length} 个`);
            }

            const items = (window as any).__llmHighlightItems as Array<{ pos: [number, number, number], id?: string | number, category?: string, name?: string }>;
            const it = items[highlightIdx];
            const p = it.pos;
            const pa = adaptCenter(p[0], p[1], p[2]);
            const pose = events.invoke('camera.getPose') as { position: { x: number, y: number, z: number } };
            const position = pose.position;
            events.fire('camera.setPose', { position: new Vec3(position.x, position.y, position.z), target: new Vec3(pa[0], pa[1], pa[2]) }, 0);
            requestAnimationFrame(() => {
                selectNearestTo(pa[0], pa[1], pa[2], { id: it.id, category: it.category, name: it.name, center: p });
            });
            highlightIdx++;
            if (highlightIdx >= highlightPts.length) {
                appendMessage('系统', '高亮完成');
            } else {
                appendMessage('系统', `已高亮 ${highlightIdx}/${highlightPts.length}`);
            }
        });
    }
}

export { LLMPanel };
