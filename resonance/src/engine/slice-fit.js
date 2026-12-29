// A node put into slices: it is drawn at the size of a slice (the same picture in every chosen slice) or at the size of
// all the chosen slices together (every slice shows its own part of it).
// node.fit = { mode: 'each' | 'group', ids: [slice tid ...], main: tid (each: whose shape the picture has), size: 'fill' | 'whole' | 'stretch' }
export const MAX_AREAS = 64;

export function fitFrom(j) {
  if (!j || !['each', 'group'].includes(j.mode)) return null;
  return { mode: j.mode, ids: (Array.isArray(j.ids) ? j.ids : []).filter((x) => typeof x === 'string'), main: typeof j.main === 'string' ? j.main : null, size: ['whole', 'stretch'].includes(j.size) ? j.size : 'fill' };
}

// The chosen slices as rectangles in the layer's picture, y up: { rects: [[x0, y0, x1, y1] ...], all: [x0, y0, x1, y1], w, h (picture, px), group, size }.
// compAsp = the composition, layAsp = the layer (a layer with another aspect is fitted inside the composition), W x H = the layer in pixels.
// null = nothing chosen (or the slices are gone): the node covers the whole layer as usual. Chosen but switched-off slices: rects is empty.
export function fitAreas(fit, mapping, compAsp, layAsp, W, H) {
  if (!fit || !fit.ids.length || !mapping) return null;
  const found = [];
  for (const sc of mapping.screens) for (const sl of sc.slices) if (fit.ids.includes(sl.tid)) found.push([sl, sc]);
  if (!found.length) return null;
  const kx = layAsp < compAsp ? layAsp / compAsp : 1, ky = layAsp < compAsp ? 1 : compAsp / layAsp;
  const rect = (I) => [(I.x - 0.5) / kx + 0.5, (0.5 - I.y - I.h) / ky + 0.5, (I.x + I.w - 0.5) / kx + 0.5, (0.5 - I.y) / ky + 0.5];
  const on = found.filter(([sl, sc]) => sl.enabled && sc.enabled && sl.input.w > 0 && sl.input.h > 0).slice(0, MAX_AREAS), group = fit.mode === 'group';
  const rects = on.map(([sl]) => rect(sl.input)); if (!rects.length) return { rects, all: [0, 0, 1, 1], w: 16, h: 16, group, size: 0 };
  const all = [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
  const px = (r) => [(r[2] - r[0]) * W, (r[3] - r[1]) * H];
  const main = found.find(([sl]) => sl.tid === fit.main) || found.find(([sl]) => sl.tid === fit.ids[0]) || found[0];
  const [mw, mh] = px(group ? all : rect(main[0].input)), asp = Math.max(0.02, Math.min(50, mw / Math.max(1e-6, mh)));
  // as many pixels as the biggest of the slices needs
  let h = 0; for (const r of group ? [all] : rects) { const [w, hh] = px(r); h = Math.max(h, hh, w / asp); }
  const k = Math.min(1, Math.max(4096, W, H) / Math.max(h, h * asp)); h *= k;
  return { rects, all, w: Math.max(16, Math.round(h * asp)), h: Math.max(16, Math.round(h)), group, size: fit.size === 'stretch' ? 2 : fit.size === 'whole' ? 0 : 1 };
}
