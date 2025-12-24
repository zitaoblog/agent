import { Color, createGraphicsDevice, Vec3 } from 'playcanvas';

import { registerCameraPosesEvents } from '../src/camera-poses';
import { registerDocEvents } from '../src/doc';
import { EditHistory } from '../src/edit-history';
import { registerEditorEvents } from '../src/editor';
import { Events } from '../src/events';
import { initFileHandler } from '../src/file-handler';
import { registerPlySequenceEvents } from '../src/ply-sequence';
import { registerPublishEvents } from '../src/publish';
import { registerRenderEvents } from '../src/render';
import { Scene } from '../src/scene';
import { getSceneConfig } from '../src/scene-config';
import { registerSelectionEvents } from '../src/selection';
import { Shortcuts } from '../src/shortcuts';
import { registerTimelineEvents } from '../src/timeline';
import { BoxSelection } from '../src/tools/box-selection';
import { BrushSelection } from '../src/tools/brush-selection';
import { FloodSelection } from '../src/tools/flood-selection';
import { LassoSelection } from '../src/tools/lasso-selection';
import { MeasureTool } from '../src/tools/measure-tool';
import { MoveTool } from '../src/tools/move-tool';
import { PolygonSelection } from '../src/tools/polygon-selection';
import { RectSelection } from '../src/tools/rect-selection';
import { RotateTool } from '../src/tools/rotate-tool';
import { ScaleTool } from '../src/tools/scale-tool';
import { SphereSelection } from '../src/tools/sphere-selection';
import { ToolManager } from '../src/tools/tool-manager';
import { registerTransformHandlerEvents } from '../src/transform-handler';
import { EditorUI } from '../src/ui/editor';
import { initLLM } from './llm/integration';
import { Minimap } from './minimap/minimap';

declare global {
    interface LaunchParams {
        readonly files: FileSystemFileHandle[];
    }

    interface Window {
        launchQueue: {
            setConsumer: (callback: (launchParams: LaunchParams) => void) => void;
        };
        scene: Scene;
    }
}

const getURLArgs = () => {
    const config = {} as any;
    const apply = (key: string, value: string) => {
        let obj: any = config;
        key.split('.').forEach((k, i, a) => {
            if (i === a.length - 1) obj[k] = value; else { if (!obj.hasOwnProperty(k)) obj[k] = {}; obj = obj[k]; }
        });
    };
    const params = new URLSearchParams(window.location.search.slice(1));
    params.forEach((value: string, key: string) => apply(key, value));
    return config;
};

const initShortcuts = (events: Events) => {
    const shortcuts = new Shortcuts(events);
    shortcuts.register(['Delete', 'Backspace'], { event: 'select.delete' });
    shortcuts.register(['Escape'], { event: 'tool.deactivate' });
    shortcuts.register(['Tab'], { event: 'selection.next' });
    shortcuts.register(['1'], { event: 'tool.move', sticky: true });
    shortcuts.register(['2'], { event: 'tool.rotate', sticky: true });
    shortcuts.register(['3'], { event: 'tool.scale', sticky: true });
    shortcuts.register(['G', 'g'], { event: 'grid.toggleVisible' });
    shortcuts.register(['C', 'c'], { event: 'tool.toggleCoordSpace' });
    shortcuts.register(['F', 'f'], { event: 'camera.focus' });
    shortcuts.register(['R', 'r'], { event: 'tool.rectSelection', sticky: true });
    shortcuts.register(['P', 'p'], { event: 'tool.polygonSelection', sticky: true });
    shortcuts.register(['L', 'l'], { event: 'tool.lassoSelection', sticky: true });
    shortcuts.register(['B', 'b'], { event: 'tool.brushSelection', sticky: true });
    shortcuts.register(['O', 'o'], { event: 'tool.floodSelection', sticky: true });
    shortcuts.register(['A', 'a'], { event: 'select.all', ctrl: true });
    shortcuts.register(['A', 'a'], { event: 'select.none', shift: true });
    shortcuts.register(['I', 'i'], { event: 'select.invert', ctrl: true });
    shortcuts.register(['H', 'h'], { event: 'select.hide' });
    shortcuts.register(['U', 'u'], { event: 'select.unhide' });
    shortcuts.register(['['], { event: 'tool.brushSelection.smaller' });
    shortcuts.register([']'], { event: 'tool.brushSelection.bigger' });
    shortcuts.register(['Z', 'z'], { event: 'edit.undo', ctrl: true, capture: true });
    shortcuts.register(['Z', 'z'], { event: 'edit.redo', ctrl: true, shift: true, capture: true });
    shortcuts.register(['M', 'm'], { event: 'camera.toggleMode' });
    shortcuts.register(['D', 'd'], { event: 'dataPanel.toggle' });
    shortcuts.register([' '], { event: 'camera.toggleOverlay' });
    return shortcuts;
};

const main = async () => {
    const events = new Events();
    initLLM(events);
    const url = new URL(window.location.href);
    const editHistory = new EditHistory(events);
    const editorUI = new EditorUI(events);
    const graphicsDevice = await createGraphicsDevice(editorUI.canvas, {
        deviceTypes: ['webgl2'], antialias: false, depth: false, stencil: false, xrCompatible: false, powerPreference: 'high-performance'
    });
    const overrides = [ getURLArgs() ];
    const sceneConfig = getSceneConfig(overrides);
    const scene = new Scene(events, sceneConfig, editorUI.canvas, graphicsDevice);

    new Minimap(events, scene);

    const bgClr = new Color();
    const selectedClr = new Color();
    const unselectedClr = new Color();
    const lockedClr = new Color();
    const setClr = (target: Color, value: Color, event: string) => { if (!target.equals(value)) { target.copy(value); events.fire(event, target); } };
    const setBgClr = (clr: Color) => setClr(bgClr, clr, 'bgClr');
    const setSelectedClr = (clr: Color) => setClr(selectedClr, clr, 'selectedClr');
    const setUnselectedClr = (clr: Color) => setClr(unselectedClr, clr, 'unselectedClr');
    const setLockedClr = (clr: Color) => setClr(lockedClr, clr, 'lockedClr');

    events.on('setBgClr', setBgClr);
    events.on('setSelectedClr', setSelectedClr);
    events.on('setUnselectedClr', setUnselectedClr);
    events.on('setLockedClr', setLockedClr);
    events.function('bgClr', () => bgClr);
    events.function('selectedClr', () => selectedClr);
    events.function('unselectedClr', () => unselectedClr);
    events.function('lockedClr', () => lockedClr);
    events.on('bgClr', (clr: Color) => { const cnv = (v: number) => `${Math.max(0, Math.min(255, (v * 255))).toFixed(0)}`; document.body.style.backgroundColor = `rgba(${cnv(clr.r)},${cnv(clr.g)},${cnv(clr.b)},1)`; });
    events.on('selectedClr', () => { scene.forceRender = true; });
    events.on('unselectedClr', () => { scene.forceRender = true; });
    events.on('lockedClr', () => { scene.forceRender = true; });

    const toColor = (v: { r:number,g:number,b:number,a:number }) => new Color(v.r, v.g, v.b, v.a);
    setBgClr(toColor(sceneConfig.bgClr));
    setSelectedClr(toColor(sceneConfig.selectedClr));
    setUnselectedClr(toColor(sceneConfig.unselectedClr));
    setLockedClr(toColor(sceneConfig.lockedClr));

    const maskCanvas = document.createElement('canvas');
    const maskContext = maskCanvas.getContext('2d')!;
    maskCanvas.setAttribute('id', 'mask-canvas');
    maskContext.globalCompositeOperation = 'copy';
    const mask = { canvas: maskCanvas, context: maskContext };

    const toolManager = new ToolManager(events);
    toolManager.register('rectSelection', new RectSelection(events, editorUI.toolsContainer.dom));
    toolManager.register('brushSelection', new BrushSelection(events, editorUI.toolsContainer.dom, mask));
    toolManager.register('floodSelection', new FloodSelection(events, editorUI.toolsContainer.dom, mask, editorUI.canvasContainer));
    toolManager.register('polygonSelection', new PolygonSelection(events, editorUI.toolsContainer.dom, mask));
    toolManager.register('lassoSelection', new LassoSelection(events, editorUI.toolsContainer.dom, mask));
    toolManager.register('sphereSelection', new SphereSelection(events, scene, editorUI.canvasContainer));
    toolManager.register('boxSelection', new BoxSelection(events, scene, editorUI.canvasContainer));
    toolManager.register('move', new MoveTool(events, scene));
    toolManager.register('rotate', new RotateTool(events, scene));
    toolManager.register('scale', new ScaleTool(events, scene));
    toolManager.register('measure', new MeasureTool(events, scene, editorUI.toolsContainer.dom, editorUI.canvasContainer));
    editorUI.toolsContainer.dom.appendChild(maskCanvas);
    (window as any).scene = scene;

    registerEditorEvents(events, editHistory, scene);
    registerSelectionEvents(events, scene);
    registerTimelineEvents(events);
    registerCameraPosesEvents(events);
    registerTransformHandlerEvents(events);
    registerPlySequenceEvents(events);
    registerPublishEvents(events);
    registerDocEvents(scene, events);
    registerRenderEvents(scene, events);
    const shortcuts = initShortcuts(events);
    initFileHandler(scene, events, editorUI.appContainer.dom);

    // override: set first-person initial focal point to (0.5, 0, 0.5)
    events.on('camera.fps', () => {
        const minZoom = scene.config.controls.minZoom;
        scene.camera.setFocalPoint(new Vec3(0.25, 0, 0.25), 0);
        scene.camera.setDistance(minZoom, 0);
    });

    scene.start();
    const loadList = url.searchParams.getAll('load');
    for (const value of loadList) {
        const decoded = decodeURIComponent(value);
        await events.invoke('import', [{ filename: decoded.split('/').pop(), url: decoded }]);
    }
    if ('launchQueue' in window) {
        window.launchQueue.setConsumer(async (launchParams: LaunchParams) => {
            for (const file of launchParams.files) {
                await events.invoke('import', [{ filename: file.name, contents: await file.getFile() }]);
            }
        });
    }
    if (loadList.length === 0) {
        try {
            const url = 'data/point_cloud-mydata-room5.ply';
            //const url = 'data/full_pcd.ply';
            const res = await fetch(url, { method: 'HEAD' });
            if (res.ok) {
                //await events.invoke('import', [{ filename: 'full_pcd.ply', url }]);
                await events.invoke('import', [{ filename: 'point_cloud-mydata-room5.ply', url }]);
            }
        } catch (e) {}
    }
};

export { main };
