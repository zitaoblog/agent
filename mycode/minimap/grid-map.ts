import { Vec3 } from 'playcanvas';
import { Splat } from '../../src/splat';

interface BBox {
    min: { x: number, y: number, z: number };
    max: { x: number, y: number, z: number };
}

export class GridMap {
    resolution: number;
    width: number;
    height: number;
    minX: number;
    minZ: number;
    data: Uint8Array;

    constructor(resolution: number = 0.1) {
        this.resolution = resolution;
        this.width = 0;
        this.height = 0;
        this.minX = 0;
        this.minZ = 0;
        this.data = new Uint8Array(0);
    }

    // Build map from bounding boxes (Scene Graph)
    buildFromBBoxes(bboxes: BBox[]) {
        if (bboxes.length === 0) return;
        
        console.log('Building GridMap from Scene Graph Bounding Boxes...');
        
        // 1. Calculate world bounds
        let minX = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxZ = -Infinity;
        
        for (const bbox of bboxes) {
            if (bbox.min.x < minX) minX = bbox.min.x;
            if (bbox.min.z < minZ) minZ = bbox.min.z;
            if (bbox.max.x > maxX) maxX = bbox.max.x;
            if (bbox.max.z > maxZ) maxZ = bbox.max.z;
        }
        
        if (!isFinite(minX)) return;

        // Add padding
        const padding = 2.0;
        this.minX = minX - padding;
        this.minZ = minZ - padding;
        const worldWidth = (maxX + padding) - this.minX;
        const worldHeight = (maxZ + padding) - this.minZ;

        this.width = Math.ceil(worldWidth / this.resolution);
        this.height = Math.ceil(worldHeight / this.resolution);
        
        this.data = new Uint8Array(this.width * this.height);

        // 2. Rasterize boxes
        for (const bbox of bboxes) {
            // Convert bbox world coords to grid coords
            const colMin = Math.max(0, Math.floor((bbox.min.x - this.minX) / this.resolution));
            const colMax = Math.min(this.width - 1, Math.floor((bbox.max.x - this.minX) / this.resolution));
            const rowMin = Math.max(0, Math.floor((bbox.min.z - this.minZ) / this.resolution));
            const rowMax = Math.min(this.height - 1, Math.floor((bbox.max.z - this.minZ) / this.resolution));

            for (let r = rowMin; r <= rowMax; r++) {
                for (let c = colMin; c <= colMax; c++) {
                    this.data[r * this.width + c] = 1;
                }
            }
        }
        
        console.log(`GridMap (BBox) built: ${this.width}x${this.height}`);
    }

    // Original method (optional backup)
    build(splats: Splat[]) {
        if (splats.length === 0) return;

        console.log('Building GridMap from splats...');

        // 1. Calculate bounds
        let minX = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxZ = -Infinity;
        let minY = Infinity, maxY = -Infinity;

        const allPositions: Float32Array[] = [];

        for (const splat of splats) {
            const positions = splat.scene.dataProcessor.calcPositions(splat);
            allPositions.push(positions);

            for (let i = 0; i < positions.length; i += 4) {
                const x = positions[i];
                const y = positions[i + 1];
                const z = positions[i + 2];
                
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (z < minZ) minZ = z;
                if (z > maxZ) maxZ = z;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }

        if (!isFinite(minX) || !isFinite(maxX)) {
            console.error('Invalid bounds for GridMap');
            return;
        }

        // Height filtering thresholds
        // Assume floor is at minY. Obstacles are slightly above floor.
        const floorThreshold = minY + 0.2; // 20cm above lowest point
        const ceilingThreshold = minY + 2.5; // 2.5m height limit

        // Add padding
        const padding = 1.0;
        this.minX = minX - padding;
        this.minZ = minZ - padding;
        const worldWidth = (maxX + padding) - this.minX;
        const worldHeight = (maxZ + padding) - this.minZ;

        this.width = Math.ceil(worldWidth / this.resolution);
        this.height = Math.ceil(worldHeight / this.resolution);
        
        if (this.width * this.height > 100000000) {
            this.resolution *= 2;
            this.width = Math.ceil(worldWidth / this.resolution);
            this.height = Math.ceil(worldHeight / this.resolution);
        }

        this.data = new Uint8Array(this.width * this.height);

        // 2. Fill grid with height filtering
        for (const positions of allPositions) {
            for (let i = 0; i < positions.length; i += 4) {
                const x = positions[i];
                const y = positions[i + 1];
                const z = positions[i + 2];
                
                // Ignore points too close to floor or too high
                if (y < floorThreshold || y > ceilingThreshold) continue;

                const col = Math.floor((x - this.minX) / this.resolution);
                const row = Math.floor((z - this.minZ) / this.resolution);

                if (col >= 0 && col < this.width && row >= 0 && row < this.height) {
                    this.data[row * this.width + col] = 1;
                }
            }
        }
        
        console.log(`GridMap built: ${this.width}x${this.height}`);
    }

    worldToGrid(worldPos: Vec3): { col: number, row: number } {
        const col = Math.floor((worldPos.x - this.minX) / this.resolution);
        const row = Math.floor((worldPos.z - this.minZ) / this.resolution);
        return { col, row };
    }

    gridToWorld(col: number, row: number): Vec3 {
        const x = this.minX + (col + 0.5) * this.resolution;
        const z = this.minZ + (row + 0.5) * this.resolution;
        return new Vec3(x, 0, z);
    }

    isOccupied(col: number, row: number): boolean {
        if (col < 0 || col >= this.width || row < 0 || row >= this.height) return true;
        return this.data[row * this.width + col] === 1;
    }
}
