// A node's own part of the sound: instead of the usual bass / mid / high, everything in that node (its music
// reaction, kicks, parameter modulation) follows one frequency range picked on the spectrum (e.g. only the
// hi-hats 8-14 kHz, or only the sub 30-60 Hz). Its kicks are the hits of that range.
// sb = { on, lo, hi, gain, thr }  (Hz, Hz, x, 0..1)
export const SOUND_PRESETS = [['Sub', 25, 60], ['Kick', 45, 110], ['Bass', 60, 250], ['Snare', 180, 400], ['Vocal', 300, 3000], ['Mids', 400, 2500], ['Hats', 6000, 14000], ['Air', 10000, 18000]];
export const defaultSound = () => ({ on: true, lo: 45, hi: 110, gain: 1, thr: 0.55 });

export function bandAudio(audio, holder, sb, a, m, dt) {
  const st = holder._snd || (holder._snd = { kickT: 9, kickN: 0, prev: 0, arm: true, L: 0 });
  const L = Math.min(1.5, audio.bandLevel(sb.lo, sb.hi, sb.part) * (sb.gain ?? 1));
  st.kickT += dt;
  const thr = sb.thr ?? 0.55;
  let hit = false;
  if (st.arm && L > thr && L > st.prev && st.kickT > 0.1) { st.kickT = 0; st.kickN++; st.arm = false; hit = true; }
  if (L < thr * 0.7) st.arm = true;
  st.prev = L; st.L = L; st.hit = hit ? performance.now() : st.hit || 0;
  const a2 = { ...a, bass: L, mid: L, high: L, level: L, kickT: st.kickT, kickN: st.kickN };
  const m2 = { ...m, bass: L, mid: L, high: L, level: L, kick: hit };
  return [a2, m2];
}
