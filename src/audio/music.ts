import * as Tone from 'tone';

let started = false;
let playing = false;

const BPM = 138;

// Baby sample for chaos blasts
let babyPlayer: Tone.Player | null = null;
let babyLoaded = false;

// Effects bus
let reverb: Tone.Reverb | null = null;
let masterComp: Tone.Compressor | null = null;
let distortion: Tone.Distortion | null = null;

// Synths
let kickSynth: Tone.MembraneSynth | null = null;
let snareSynth: Tone.NoiseSynth | null = null;
let hihatSynth: Tone.NoiseSynth | null = null;
let hihatOpenSynth: Tone.NoiseSynth | null = null;
let bassSynth: Tone.MonoSynth | null = null;
let leadSynth: Tone.Synth | null = null;
let acidSynth: Tone.MonoSynth | null = null;

// Parts
let kickPart: Tone.Sequence | null = null;
let snarePart: Tone.Sequence | null = null;
let hihatPart: Tone.Sequence | null = null;
let bassPart: Tone.Sequence | null = null;
let leadPart: Tone.Sequence | null = null;
let acidPart: Tone.Sequence | null = null;

function initSynths() {
  // Master chain: distortion → compressor → reverb → destination
  reverb = new Tone.Reverb({ decay: 1.5, wet: 0.2 }).toDestination();
  masterComp = new Tone.Compressor({ threshold: -12, ratio: 4, attack: 0.003, release: 0.1 }).connect(reverb);
  distortion = new Tone.Distortion({ distortion: 0.15, wet: 0.3 }).connect(masterComp);

  // KICK — heavy 4-on-the-floor
  kickSynth = new Tone.MembraneSynth({
    pitchDecay: 0.08,
    octaves: 6,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.2 },
    volume: -4,
  }).connect(masterComp);

  // SNARE — harsh industrial noise
  snareSynth = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.15, sustain: 0, release: 0.1 },
    volume: -6,
  }).connect(distortion);

  // CLOSED HI-HAT — tight and clicky
  hihatSynth = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.03, sustain: 0, release: 0.01 },
    volume: -10,
  }).connect(reverb);

  // OPEN HI-HAT — longer decay, more noise
  hihatOpenSynth = new Tone.NoiseSynth({
    noise: { type: 'pink' },
    envelope: { attack: 0.001, decay: 0.2, sustain: 0.05, release: 0.15 },
    volume: -10,
  }).connect(reverb);

  // BASS — acid-ish sub bass
  bassSynth = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { Q: 8, type: 'lowpass', rolloff: -24 },
    envelope: { attack: 0.005, decay: 0.2, sustain: 0.4, release: 0.1 },
    filterEnvelope: { attack: 0.005, decay: 0.1, sustain: 0.2, release: 0.2, baseFrequency: 60, octaves: 2 },
    volume: -10,
  }).connect(masterComp);

  // LEAD — detuned saw for stabs
  leadSynth = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.01, decay: 0.15, sustain: 0.2, release: 0.3 },
    volume: -14,
  }).connect(distortion);

  // ACID — 303-style squelch
  acidSynth = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { Q: 12, type: 'lowpass', rolloff: -24 },
    envelope: { attack: 0.005, decay: 0.1, sustain: 0, release: 0.05 },
    filterEnvelope: { attack: 0.005, decay: 0.15, sustain: 0, release: 0.1, baseFrequency: 200, octaves: 3.5 },
    volume: -12,
  }).connect(distortion);

  // Baby sample
  babyPlayer = new Tone.Player({
    url: '/baby-laugh.mp3',
    volume: -2,
    onload: () => { babyLoaded = true; },
  }).connect(reverb);
}

function initParts() {
  Tone.getTransport().bpm.value = BPM;

  // KICK: 4 on the floor, every beat
  kickPart = new Tone.Sequence((t, v) => {
    if (v) kickSynth?.triggerAttackRelease('C1', '8n', t);
  }, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], '16n');
  kickPart.loop = true;

  // SNARE: 2 and 4, with ghost hits
  snarePart = new Tone.Sequence((t, v) => {
    if (v === 2) {
      snareSynth?.triggerAttackRelease('8n', t);
    } else if (v === 1) {
      // ghost hit — quieter
      const origVol = snareSynth?.volume.value ?? -6;
      if (snareSynth) snareSynth.volume.value = origVol - 8;
      snareSynth?.triggerAttackRelease('32n', t);
      if (snareSynth) snareSynth.volume.value = origVol;
    }
  }, [0, 0, 0, 1, 2, 0, 1, 0, 0, 1, 0, 0, 2, 0, 0, 1], '16n');
  snarePart.loop = true;

  // HI-HATS: relentless 16ths with open hats on offbeats
  hihatPart = new Tone.Sequence((t, v) => {
    if (v === 2) {
      hihatOpenSynth?.triggerAttackRelease('16n', t);
    } else if (v === 1) {
      hihatSynth?.triggerAttackRelease('32n', t);
    }
  }, [1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1], '16n');
  hihatPart.loop = true;

  // BASS: driving 16th note pattern
  const bassPattern = [
    'C1', 'C1', null, 'C1', null, 'C1', 'C1', null,
    'Eb1', 'Eb1', null, 'Eb1', null, 'F1', null, 'G1',
  ];
  bassPart = new Tone.Sequence((t, note) => {
    if (note) bassSynth?.triggerAttackRelease(note, '16n', t);
  }, bassPattern, '16n');
  bassPart.loop = true;

  // LEAD: staccato stabs on offbeats
  const leadPattern = [
    null, null, 'C4', null, null, null, 'Eb4', null,
    null, 'G4', null, null, 'F4', null, null, null,
    null, null, 'Eb4', null, null, null, 'C4', null,
    null, 'G3', null, null, null, null, 'Bb3', null,
  ];
  leadPart = new Tone.Sequence((t, note) => {
    if (note) leadSynth?.triggerAttackRelease(note, '16n', t);
  }, leadPattern, '16n');
  leadPart.loop = true;

  // ACID: squelchy 303 line
  const acidPattern = [
    'C2', 'C2', 'C3', 'C2', 'Eb2', null, 'C2', 'G2',
    'F2', null, 'F2', 'F3', 'Eb2', 'C2', null, 'G2',
  ];
  acidPart = new Tone.Sequence((t, note) => {
    if (note) acidSynth?.triggerAttackRelease(note, '32n', t);
  }, acidPattern, '16n');
  acidPart.loop = true;
}

export async function startMusic() {
  if (playing) return;

  if (!started) {
    await Tone.start();
    initSynths();
    initParts();
    started = true;
  }

  kickPart?.start(0);
  snarePart?.start(0);
  hihatPart?.start(0);
  bassPart?.start(0);
  leadPart?.start(0);
  acidPart?.start(0);
  Tone.getTransport().start();
  playing = true;
}

export function stopMusic() {
  if (!playing) return;
  Tone.getTransport().stop();
  kickPart?.stop();
  snarePart?.stop();
  hihatPart?.stop();
  bassPart?.stop();
  leadPart?.stop();
  acidPart?.stop();
  playing = false;
}

export function isMusicPlaying() {
  return playing;
}

// Play baby laugh sample when someone gets blasted
export function playChaosBlast() {
  if (!started) return;
  if (babyLoaded && babyPlayer) {
    babyPlayer.stop();
    babyPlayer.start();
  }
}

// Play a sunk celebration — rising rave stab
export function playSunkSound() {
  if (!started) return;
  const fx = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { Q: 6, type: 'lowpass', rolloff: -24 },
    envelope: { attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.3 },
    filterEnvelope: { attack: 0.01, decay: 0.3, sustain: 0, release: 0.2, baseFrequency: 300, octaves: 4 },
    volume: -6,
  }).connect(reverb!);
  const now = Tone.now();
  fx.triggerAttackRelease('C4', '16n', now);
  fx.triggerAttackRelease('Eb4', '16n', now + 0.08);
  fx.triggerAttackRelease('G4', '16n', now + 0.16);
  fx.triggerAttackRelease('C5', '8n', now + 0.24);
  setTimeout(() => fx.dispose(), 2000);
}

// ─── Ski Sound Effects ───

// Jump: airy whoosh + rising sparkle
export function playJumpSound() {
  if (!started) return;
  // Whoosh noise burst
  const whoosh = new Tone.NoiseSynth({
    noise: { type: 'pink' },
    envelope: { attack: 0.01, decay: 0.3, sustain: 0, release: 0.2 },
    volume: -12,
  }).connect(reverb!);
  whoosh.triggerAttackRelease('8n');
  // Rising sparkle
  const sparkle = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.01, decay: 0.15, sustain: 0, release: 0.2 },
    volume: -10,
  }).connect(reverb!);
  const now = Tone.now();
  sparkle.triggerAttackRelease('E5', '32n', now);
  sparkle.triggerAttackRelease('G5', '32n', now + 0.06);
  sparkle.triggerAttackRelease('B5', '32n', now + 0.12);
  sparkle.triggerAttackRelease('E6', '16n', now + 0.18);
  setTimeout(() => { whoosh.dispose(); sparkle.dispose(); }, 2000);
}

// Crash: harsh impact thud
export function playCrashSound() {
  if (!started) return;
  const thud = new Tone.MembraneSynth({
    pitchDecay: 0.05,
    octaves: 4,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.1 },
    volume: -4,
  }).connect(masterComp!);
  const crunch = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.05 },
    volume: -8,
  }).connect(distortion!);
  thud.triggerAttackRelease('G1', '16n');
  crunch.triggerAttackRelease('32n');
  setTimeout(() => { thud.dispose(); crunch.dispose(); }, 1000);
}

// Snowball throw: short whoosh
export function playThrowSound() {
  if (!started) return;
  const whoosh = new Tone.NoiseSynth({
    noise: { type: 'pink' },
    envelope: { attack: 0.01, decay: 0.15, sustain: 0, release: 0.1 },
    volume: -14,
  }).connect(reverb!);
  whoosh.triggerAttackRelease('16n');
  const pew = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.01, decay: 0.08, sustain: 0, release: 0.05 },
    volume: -16,
  }).connect(reverb!);
  pew.triggerAttackRelease('C5', '32n', Tone.now() + 0.02);
  setTimeout(() => { whoosh.dispose(); pew.dispose(); }, 1000);
}

// Food pickup: cheerful coin-collect chime
export function playFoodPickupSound() {
  if (!started) return;
  const chime = new Tone.Synth({
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.005, decay: 0.12, sustain: 0, release: 0.15 },
    volume: -8,
  }).connect(reverb!);
  const now = Tone.now();
  chime.triggerAttackRelease('E5', '32n', now);
  chime.triggerAttackRelease('A5', '16n', now + 0.07);
  setTimeout(() => chime.dispose(), 1000);
}

// Snowball hit confirmation: crunchy impact pop
export function playSnowballHitSound() {
  if (!started) return;
  const pop = new Tone.MembraneSynth({
    pitchDecay: 0.03,
    octaves: 3,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.05 },
    volume: -6,
  }).connect(reverb!);
  const crunch = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.03 },
    volume: -12,
  }).connect(reverb!);
  pop.triggerAttackRelease('E2', '32n');
  crunch.triggerAttackRelease('32n');
  setTimeout(() => { pop.dispose(); crunch.dispose(); }, 1000);
}

// Wipeout: extended crash + descending tone
export function playWipeoutSound() {
  if (!started) return;
  const slide = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { Q: 4, type: 'lowpass', rolloff: -24 },
    envelope: { attack: 0.01, decay: 0.4, sustain: 0.1, release: 0.3 },
    filterEnvelope: { attack: 0.01, decay: 0.2, sustain: 0, release: 0.3, baseFrequency: 100, octaves: 2 },
    volume: -10,
  }).connect(distortion!);
  const now = Tone.now();
  slide.triggerAttackRelease('C3', '8n', now);
  slide.triggerAttackRelease('G2', '8n', now + 0.1);
  slide.triggerAttackRelease('C2', '4n', now + 0.2);
  setTimeout(() => slide.dispose(), 2000);
}
