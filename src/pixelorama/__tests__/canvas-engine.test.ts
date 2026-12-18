import { describe, expect, it } from 'vitest';
import {
  addFrameToProject,
  addLayerToProject,
  bresenhamLine,
  compositeFrame,
  compositeFrameHexGrid,
  createBlankProject,
  createEmptyGrid,
  createHistory,
  decodeAsciiMapToGrid,
  deleteFrameFromProject,
  deleteLayerFromProject,
  drawRectOnGrid,
  duplicateLayerInProject,
  encodeGridToAsciiMap,
  floodFill,
  getSymmetryPoints,
  MAX_UNDO_STEPS,
  pixelIndex,
  pushHistory,
  redoHistory,
  reorderLayerInProject,
  stampBrush,
  undoHistory,
  updateActiveCel,
} from '../canvas-engine';
import { createStarterProjects } from '../starter-projects';
import { parseImportedProjectJson, serializeProjectJson } from '../storage';

describe('Pixelorama canvas-engine', () => {
  it('computes exact Bresenham lines across horizontal and vertical axes', () => {
    const horiz = bresenhamLine(1, 2, 5, 2);
    expect(horiz).toEqual([
      { x: 1, y: 2 },
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 4, y: 2 },
      { x: 5, y: 2 },
    ]);

    const vert = bresenhamLine(4, 5, 4, 2);
    expect(vert).toEqual([
      { x: 4, y: 5 },
      { x: 4, y: 4 },
      { x: 4, y: 3 },
      { x: 4, y: 2 },
    ]);
  });

  it('computes exact Bresenham diagonal and steep reversed lines', () => {
    const diag = bresenhamLine(0, 0, 4, 4);
    expect(diag).toHaveLength(5);
    expect(diag[0]).toEqual({ x: 0, y: 0 });
    expect(diag[4]).toEqual({ x: 4, y: 4 });

    const steepReverse = bresenhamLine(3, 8, 1, 2);
    expect(steepReverse[0]).toEqual({ x: 3, y: 8 });
    expect(steepReverse[steepReverse.length - 1]).toEqual({ x: 1, y: 2 });
    expect(steepReverse).toHaveLength(7);
  });

  it('computes horizontal and vertical symmetry mirror points accurately', () => {
    const hOnly = getSymmetryPoints(2, 3, 16, 16, { horizontal: true, vertical: false });
    expect(hOnly).toEqual([
      { x: 2, y: 3 },
      { x: 13, y: 3 },
    ]);

    const vOnly = getSymmetryPoints(2, 3, 16, 16, { horizontal: false, vertical: true });
    expect(vOnly).toEqual([
      { x: 2, y: 3 },
      { x: 2, y: 12 },
    ]);
  });

  it('computes quadrant H+V symmetry and deduplicates center pixels on odd dimensions', () => {
    const hv = getSymmetryPoints(1, 2, 16, 16, { horizontal: true, vertical: true });
    expect(hv).toEqual([
      { x: 1, y: 2 },
      { x: 14, y: 2 },
      { x: 1, y: 13 },
      { x: 14, y: 13 },
    ]);

    // Center pixel on odd dimension should deduplicate to 1 point
    const oddCenter = getSymmetryPoints(2, 2, 5, 5, { horizontal: true, vertical: true });
    expect(oddCenter).toEqual([{ x: 2, y: 2 }]);
  });

  it('stamps multi-size brushes cleanly with clipping and symmetry', () => {
    const empty = createEmptyGrid(8, 8);
    const stamped = stampBrush(empty, 8, 8, 1, 1, '#ff004d', 2, {
      horizontal: true,
      vertical: false,
    });
    // Left 2x2 footprint at (1,1) -> (1,1),(2,1),(1,2),(2,2) and mirrored on right -> (6,1),(5,1),(6,2),(5,2)
    expect(stamped[pixelIndex(1, 1, 8)]).toBe('#ff004d');
    expect(stamped[pixelIndex(2, 2, 8)]).toBe('#ff004d');
    expect(stamped[pixelIndex(6, 1, 8)]).toBe('#ff004d');
    expect(stamped[pixelIndex(5, 2, 8)]).toBe('#ff004d');
    expect(stamped.filter(Boolean)).toHaveLength(8);
  });

  it('draws outline and filled rectangles accurately', () => {
    const empty = createEmptyGrid(8, 8);
    const outline = drawRectOnGrid(empty, 8, 8, 1, 1, 4, 4, '#29adff', false);
    expect(outline.filter(Boolean)).toHaveLength(12); // 4x4 perimeter = 12
    expect(outline[pixelIndex(2, 2, 8)]).toBe('');

    const filled = drawRectOnGrid(empty, 8, 8, 1, 1, 4, 4, '#29adff', true);
    expect(filled.filter(Boolean)).toHaveLength(16);
    expect(filled[pixelIndex(2, 2, 8)]).toBe('#29adff');
  });

  it('flood-fills enclosed regions without leaking across borders and supports symmetry fill', () => {
    let grid = createEmptyGrid(8, 8);
    // Draw closed 5x5 border from (1,1) to (5,5)
    grid = drawRectOnGrid(grid, 8, 8, 1, 1, 5, 5, '#000000', false);
    const filled = floodFill(grid, 8, 8, 3, 3, '#00e436');

    // Interior 3x3 is filled, exterior stays transparent
    expect(filled[pixelIndex(2, 2, 8)]).toBe('#00e436');
    expect(filled[pixelIndex(4, 4, 8)]).toBe('#00e436');
    expect(filled[pixelIndex(0, 0, 8)]).toBe('');
    expect(filled[pixelIndex(7, 7, 8)]).toBe('');

    // No-op when filling with identical color
    const noop = floodFill(filled, 8, 8, 3, 3, '#00e436');
    expect(noop).toEqual(filled);

    // Symmetry fill across a vertical divider
    let split = createEmptyGrid(8, 8);
    for (let y = 0; y < 8; y += 1) {
      split[pixelIndex(3, y, 8)] = '#181425';
      split[pixelIndex(4, y, 8)] = '#181425';
    }
    const symFilled = floodFill(split, 8, 8, 1, 4, '#ffec27', {
      horizontal: true,
      vertical: false,
    });
    expect(symFilled[pixelIndex(0, 0, 8)]).toBe('#ffec27');
    expect(symFilled[pixelIndex(7, 7, 8)]).toBe('#ffec27');
  });

  it('composites multi-layer alpha blending bottom-to-top and excludes hidden layers', () => {
    let project = createBlankProject('Blend Test', 16);
    const bottomGrid = createEmptyGrid(16, 16);
    bottomGrid[pixelIndex(0, 0, 16)] = '#0000ff'; // blue base
    project = updateActiveCel(project, bottomGrid);

    const topGrid = createEmptyGrid(16, 16);
    topGrid[pixelIndex(0, 0, 16)] = '#ff0000'; // red top
    project = addLayerToProject(project, 'Top Red', topGrid);
    project = {
      ...project,
      layers: project.layers.map((l, i) => (i === 1 ? { ...l, opacity: 50 } : l)),
    };

    const blended = compositeFrame(project, 0);
    // 50% red over 100% blue -> ~128, 0, 128, 255
    expect(blended[0]).toBeGreaterThanOrEqual(126);
    expect(blended[0]).toBeLessThanOrEqual(129);
    expect(blended[1]).toBe(0);
    expect(blended[2]).toBeGreaterThanOrEqual(126);
    expect(blended[2]).toBeLessThanOrEqual(129);
    expect(blended[3]).toBe(255);

    // Hide top layer -> pure blue shows through
    const hiddenTop = {
      ...project,
      layers: project.layers.map((l, i) => (i === 1 ? { ...l, visible: false } : l)),
    };
    const hexes = compositeFrameHexGrid(hiddenTop, 0);
    expect(hexes[0]).toBe('#0000ff');
  });

  it('supports layer duplicate/reorder/delete and frame add/duplicate/delete safely', () => {
    let project = createBlankProject('Layers & Frames', 16);
    const firstLayerId = project.layers[0].id;
    // Cannot delete last remaining layer
    expect(deleteLayerFromProject(project, firstLayerId).layers).toHaveLength(1);

    project = duplicateLayerInProject(project, firstLayerId);
    expect(project.layers).toHaveLength(2);
    const secondLayerId = project.layers[1].id;

    project = reorderLayerInProject(project, secondLayerId, 'down');
    expect(project.layers[0].id).toBe(secondLayerId);

    project = addFrameToProject(project, true);
    expect(project.frames).toHaveLength(2);
    expect(project.activeFrameIndex).toBe(1);

    project = deleteFrameFromProject(project, 1);
    expect(project.frames).toHaveLength(1);
    expect(deleteFrameFromProject(project, 0).frames).toHaveLength(1);
  });

  it('enforces 50-step Undo/Redo history cap cleanly', () => {
    let hist = createHistory(0);
    for (let i = 1; i <= 65; i += 1) {
      hist = pushHistory(hist, i);
    }
    expect(hist.present).toBe(65);
    expect(hist.past).toHaveLength(MAX_UNDO_STEPS);
    expect(hist.past[0]).toBe(15);

    hist = undoHistory(hist);
    expect(hist.present).toBe(64);
    expect(hist.future).toEqual([65]);

    hist = redoHistory(hist);
    expect(hist.present).toBe(65);
    expect(hist.future).toEqual([]);
  });

  it('round-trips ASCII pixel maps, starter animated sprites, and JSON project serialization', () => {
    const starters = createStarterProjects();
    expect(starters).toHaveLength(3);
    for (const s of starters) {
      expect(s.width).toBe(16);
      expect(s.frames).toHaveLength(4);
      expect(s.layers).toHaveLength(2);
      const grid = compositeFrameHexGrid(s, 0);
      expect(grid.filter(Boolean).length).toBeGreaterThan(20);

      const { palette, rows } = encodeGridToAsciiMap(grid, s.width, s.height);
      const decoded = decodeAsciiMapToGrid(palette, rows, s.width, s.height);
      expect(decoded).toEqual(grid);
    }

    const json = serializeProjectJson(starters[0]);
    const restored = parseImportedProjectJson(json);
    expect(restored).not.toBeNull();
    expect(restored?.name).toBe(starters[0].name);
    expect(restored?.frames).toHaveLength(4);
    expect(parseImportedProjectJson('not valid json')).toBeNull();
  });
});
