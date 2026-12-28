// Finds people in a small picture (off the UI thread, offline): { id, w, h, rgba } in, { id, mask } out.
// The mask is 0..255 per pixel, top row first, the same size as the picture.
const base = new URL('../vendor/mediapipe/', self.location.href).href;
// nothing but the app's own files is ever loaded from here
const realFetch = self.fetch.bind(self);
self.fetch = (u, o) => new URL(u?.url || u, self.location.href).host === self.location.host ? realFetch(u, o) : Promise.reject(new Error('offline only'));
self.exports = {};
importScripts(base + 'vision_bundle.js');
const { ImageSegmenter } = self.exports;

// ?precise: a bigger model on the graphics card (its first mask is "background", the others are hair, skin, clothes…)
const precise = self.location.search.includes('precise');
const ready = (async () => {
  const model = new Uint8Array(await (await fetch(base + (precise ? 'person-precise.tflite' : 'person.tflite'))).arrayBuffer());
  return ImageSegmenter.createFromOptions(
    { wasmLoaderPath: base + 'vision_wasm_internal.js', wasmBinaryPath: base + 'vision_wasm_internal.wasm' },
    { ...(precise ? { canvas: new OffscreenCanvas(256, 256) } : {}), baseOptions: { modelAssetBuffer: model, delegate: precise ? 'GPU' : 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
})();
ready.then(() => postMessage({ ready: true }), (e) => postMessage({ error: String(e?.message || e) }));

onmessage = async ({ data }) => {
  try {
    const seg = await ready;
    const r = seg.segment(new ImageData(new Uint8ClampedArray(data.rgba), data.w, data.h));
    const m = r.confidenceMasks[0], f = m.getAsFloat32Array();
    const mask = new Uint8Array(f.length);
    for (let i = 0; i < f.length; i++) mask[i] = (precise ? 1 - f[i] : f[i]) * 255;
    r.close();
    postMessage({ id: data.id, mask, w: m.width, h: m.height }, [mask.buffer]);
  } catch (e) { postMessage({ id: data.id, error: String(e?.message || e) }); }
};
