import { Color, Vec3 } from 'playcanvas';
import { Events } from '../../src/events';
import { Scene } from '../../src/scene';
import { Splat } from '../../src/splat';
import { ElementType } from '../../src/element';
import { GridMap } from './grid-map';

export class Minimap {
    events: Events;
    scene: Scene;
    gridMap: GridMap;
    
    container: HTMLDivElement;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    
    // Config
    size: number = 200; // px
    zoom: number = 1.0; // Scale factor for map display
    
    // State
    isMapBuilt: boolean = false;
    mapImage: ImageData | null = null;
    offscreenCanvas: HTMLCanvasElement;
    offscreenCtx: CanvasRenderingContext2D;

    constructor(events: Events, scene: Scene) {
        this.events = events;
        this.scene = scene;
        this.gridMap = new GridMap(0.1); // 10cm resolution

        this.createUI();
        
        // Listeners
        this.scene.app.on('update', this.onUpdate, this);
        this.events.on('minimap.build', this.buildMap, this);
        
        // Auto-build after a short delay
        setTimeout(() => this.buildMap(), 2000);
    }

    createUI() {
        this.container = document.createElement('div');
        this.container.id = 'minimap-container';
        this.container.style.position = 'absolute';
        this.container.style.bottom = '20px';
        this.container.style.left = '20px';
        this.container.style.width = `${this.size}px`;
        this.container.style.height = `${this.size}px`;
        this.container.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
        this.container.style.border = '2px solid rgba(255, 255, 255, 0.2)';
        this.container.style.borderRadius = '8px';
        this.container.style.overflow = 'hidden';
        this.container.style.zIndex = '100';
        this.container.style.pointerEvents = 'none';

        this.canvas = document.createElement('canvas');
        this.canvas.width = this.size;
        this.canvas.height = this.size;
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';
        
        this.ctx = this.canvas.getContext('2d')!;
        this.container.appendChild(this.canvas);
        document.body.appendChild(this.container);

        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCtx = this.offscreenCanvas.getContext('2d')!;
    }

    async buildMap() {
        console.log('Building minimap...');

        // Try to load Scene Graph first
        try {
            const response = await fetch('data/scene_graph.json');
            if (response.ok) {
                const json = await response.json();
                if (json.nodes && json.nodes.length > 0) {
                    const bboxes = json.nodes.map((node: any) => ({
                        min: { x: node.bbox[0][0], y: node.bbox[0][1], z: node.bbox[0][2] },
                        max: { x: node.bbox[1][0], y: node.bbox[1][1], z: node.bbox[1][2] }
                    }));
                    this.gridMap.buildFromBBoxes(bboxes);
                }
            }
        } catch (e) {
            console.warn('Failed to load scene graph for minimap:', e);
        }

        // If no map built from bbox (or maybe we want both?), fallback to splats
        // For now, if bbox map succeeded, width > 0
        if (this.gridMap.width === 0) {
            const splats = this.scene.getElementsByType(ElementType.splat) as Splat[];
            const visibleSplats = splats.filter(s => s.visible);
            if (visibleSplats.length > 0) {
                this.gridMap.build(visibleSplats);
            }
        }
        
        if (this.gridMap.width > 0 && this.gridMap.height > 0) {
            // Render grid map to offscreen canvas
            this.offscreenCanvas.width = this.gridMap.width;
            this.offscreenCanvas.height = this.gridMap.height;
            
            const imgData = this.offscreenCtx.createImageData(this.gridMap.width, this.gridMap.height);
            const data = imgData.data;
            
            for (let i = 0; i < this.gridMap.data.length; i++) {
                const isOccupied = this.gridMap.data[i] === 1;
                const idx = i * 4;
                if (isOccupied) {
                    data[idx] = 100;     // R
                    data[idx + 1] = 100; // G
                    data[idx + 2] = 100; // B
                    data[idx + 3] = 255; // A
                } else {
                    data[idx] = 255;
                    data[idx + 1] = 255;
                    data[idx + 2] = 255;
                    data[idx + 3] = 50;  // Semi-transparent white
                }
            }
            
            this.offscreenCtx.putImageData(imgData, 0, 0);
            this.isMapBuilt = true;
        }
    }

    onUpdate() {
        if (!this.isMapBuilt) return;

        this.ctx.clearRect(0, 0, this.size, this.size);
        this.ctx.fillStyle = '#222';
        this.ctx.fillRect(0, 0, this.size, this.size);

        const cameraPos = this.scene.camera.entity.getPosition();
        const cameraFwd = this.scene.camera.entity.forward;
        const camGrid = this.gridMap.worldToGrid(cameraPos);
        
        this.ctx.save();
        this.ctx.translate(this.size / 2, this.size / 2);
        const scale = this.zoom;
        this.ctx.scale(scale, scale);
        this.ctx.translate(-camGrid.col, -camGrid.row);
        this.ctx.drawImage(this.offscreenCanvas, 0, 0);
        this.ctx.restore();
        
        // Draw Camera Icon
        this.ctx.save();
        this.ctx.translate(this.size / 2, this.size / 2);
        const angle = Math.atan2(cameraFwd.z, cameraFwd.x);
        this.ctx.rotate(angle);
        
        this.ctx.fillStyle = 'red';
        this.ctx.beginPath();
        this.ctx.moveTo(10, 0);
        this.ctx.lineTo(-5, 5);
        this.ctx.lineTo(-5, -5);
        this.ctx.closePath();
        this.ctx.fill();
        this.ctx.restore();
        
        this.ctx.fillStyle = 'white';
        this.ctx.font = '10px sans-serif';
        this.ctx.fillText(`Pos: ${cameraPos.x.toFixed(1)}, ${cameraPos.z.toFixed(1)}`, 5, 15);
    }
}
