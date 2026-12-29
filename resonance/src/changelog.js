// What every update did: shown in Settings → UPDATES. The newest version comes first; add one entry per release.
// a = added, c = changed / improved, f = fixed
export const CHANGELOG = [
  { v: '0.6.99', d: '2026-12-29',
    a: ['Dot Cloth generator: a cloth of lit dots with folds, which the bass tears open',
      'Slime Network, 3D figure: pick a model from the library; the network forms it, grows out of it, flows around it or comes from the sides and covers it',
      'Slime Network: single branches wither after a time you set and new ones grow, without end (Grow again → Branch by branch, without end)',
      'Colours: the ◉ button blinks the details that a colour changes',
      'Mac version for Apple silicon (M processors)',
      'Settings: this list of updates'],
    f: ['Generators with several colours: making one colour white, grey or dark no longer recolours the details of the other colours'] },
  { v: '0.6.98', d: '2026-12-29', a: ['Neon Droplets generator: melting drops that open into rings while the colours go round'] },
  { v: '0.6.97', d: '2026-12-29', a: ['Slime Network generator: a living network that searches its way and joins into veins'] },
  { v: '0.6.96', d: '2026-12-29',
    a: ['Live music analysis by a small neural network: kick, snare / clap, hats, percussion, bass line, synths, vocals, build-up, stereo width',
      'Every part of the music can drive any parameter (♪), Audio react, "Graphic", and the Audio and Trigger nodes'],
    c: ['Tempo and the place in the bar are found more reliably'] },
  { v: '0.6.95', d: '2026-12-28',
    a: ['Every layer has its own GO button, transition time and transition blend', 'The node editor previews a layer that is not live without touching the output'],
    c: ['MIDI / key mappings and Layer Effects knobs belong to each layer; global effects stay shared'] },
  { v: '0.6.94', d: '2026-12-28', c: ['Deleting a node from the middle of a chain keeps the chain connected'] },
  { v: '0.6.93', d: '2026-12-28', a: ['Comic Hits and Block Burst effects', 'Neon Capsules and Molten Glitch generators'] },
  { v: '0.6.92', d: '2026-12-28', a: ['Neon Echo effect', 'Background Remove (AI) effect, works offline'], f: ['Video, pictures, camera and NDI used as a layer source were upside down'] },
];
