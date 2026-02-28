import * as Tone from 'tone';

let started = false;
let playing = false;

// Game Boy-style chiptune sequences
const BPM = 140;

// Pentatonic desert-y melody in C minor
const melodyNotes = [
  ['C4', '8n'], ['Eb4', '8n'], ['F4', '8n'], ['G4', '8n'],
  ['Eb4', '8n'], ['F4', '4n'], ['C4', '8n'],
  ['G4', '8n'], ['F4', '8n'], ['Eb4', '8n'], ['C4', '8n'],
  ['Eb4', '4n'], ['G3', '4n'],
  ['C4', '8n'], ['G3', '8n'], ['Eb4', '8n'], ['F4', '8n'],
  ['G4', '4n'], ['F4', '8n'], ['Eb4', '8n'],
  ['C4', '8n'], ['Eb4', '8n'], ['F4', '4n'], ['C4', '4n'],
] as const;

const bassNotes = [
  ['C2', '4n'], ['C2', '4n'], ['Eb2', '4n'], ['Eb2', '4n'],
  ['F2', '4n'], ['F2', '4n'], ['G2', '4n'], ['G2', '4n'],
  ['Ab2', '4n'], ['Ab2', '4n'], ['Eb2', '4n'], ['Eb2', '4n'],
  ['F2', '4n'], ['G2', '4n'], ['C2', '4n'], ['C2', '4n'],
] as const;

const arpeggioNotes = [
  'C3', 'Eb3', 'G3', 'Eb3', 'F3', 'Ab3', 'C4', 'Ab3',
  'G3', 'Bb3', 'D4', 'Bb3', 'Eb3', 'G3', 'Bb3', 'G3',
] as const;

let melodySynth: Tone.Synth | null = null;
let bassSynth: Tone.Synth | null = null;
let arpSynth: Tone.Synth | null = null;
let noiseSynth: Tone.NoiseSynth | null = null;
let melodyPart: Tone.Part | null = null;
let bassPart: Tone.Sequence | null = null;
let arpPart: Tone.Sequence | null = null;
let drumPart: Tone.Sequence | null = null;

function initSynths() {
  // Square wave lead — classic Game Boy
  melodySynth = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.01, decay: 0.1, sustain: 0.3, release: 0.1 },
    volume: -14,
  }).toDestination();

  // Square wave bass
  bassSynth = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.01, decay: 0.2, sustain: 0.4, release: 0.1 },
    volume: -16,
  }).toDestination();

  // Pulse arpeggio
  arpSynth = new Tone.Synth({
    oscillator: { type: 'pulse', width: 0.25 } as any,
    envelope: { attack: 0.005, decay: 0.05, sustain: 0.1, release: 0.05 },
    volume: -20,
  }).toDestination();

  // Noise for drums
  noiseSynth = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.03 },
    volume: -18,
  }).toDestination();
}

function initParts() {
  Tone.getTransport().bpm.value = BPM;

  // Melody
  let time = 0;
  const melodyEvents: [number, { note: string; dur: string }][] = [];
  for (const [note, dur] of melodyNotes) {
    melodyEvents.push([time, { note, dur }]);
    time += Tone.Time(dur).toSeconds();
  }
  melodyPart = new Tone.Part((t, val) => {
    melodySynth?.triggerAttackRelease(val.note, val.dur, t);
  }, melodyEvents);
  melodyPart.loop = true;
  melodyPart.loopEnd = time;

  // Bass
  bassPart = new Tone.Sequence((t, note) => {
    bassSynth?.triggerAttackRelease(note, '8n', t);
  }, bassNotes as unknown as string[], '4n');
  bassPart.loop = true;

  // Arpeggio (16th notes)
  arpPart = new Tone.Sequence((t, note) => {
    arpSynth?.triggerAttackRelease(note, '32n', t);
  }, arpeggioNotes as unknown as string[], '16n');
  arpPart.loop = true;

  // Drums — kick and snare pattern
  const drumPattern = [1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0];
  drumPart = new Tone.Sequence((t, hit) => {
    if (hit) noiseSynth?.triggerAttackRelease('16n', t);
  }, drumPattern, '16n');
  drumPart.loop = true;
}

export async function startMusic() {
  if (playing) return;

  if (!started) {
    await Tone.start();
    initSynths();
    initParts();
    started = true;
  }

  melodyPart?.start(0);
  bassPart?.start(0);
  arpPart?.start(0);
  drumPart?.start(0);
  Tone.getTransport().start();
  playing = true;
}

export function stopMusic() {
  if (!playing) return;
  Tone.getTransport().stop();
  melodyPart?.stop();
  bassPart?.stop();
  arpPart?.stop();
  drumPart?.stop();
  playing = false;
}

export function isMusicPlaying() {
  return playing;
}

// Play a chaos blast sound effect
export function playChaosBlast() {
  if (!started) return;
  const fx = new Tone.Synth({
    oscillator: { type: 'sawtooth' },
    envelope: { attack: 0.01, decay: 0.3, sustain: 0, release: 0.1 },
    volume: -8,
  }).toDestination();
  fx.triggerAttackRelease('C2', '8n');
  // Pitch bend down for impact
  fx.frequency.rampTo(30, 0.3);
  setTimeout(() => fx.dispose(), 1000);
}

// Play a sunk celebration sound
export function playSunkSound() {
  if (!started) return;
  const fx = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.01, decay: 0.1, sustain: 0.3, release: 0.2 },
    volume: -10,
  }).toDestination();
  const now = Tone.now();
  fx.triggerAttackRelease('C5', '16n', now);
  fx.triggerAttackRelease('E5', '16n', now + 0.1);
  fx.triggerAttackRelease('G5', '16n', now + 0.2);
  fx.triggerAttackRelease('C6', '8n', now + 0.3);
  setTimeout(() => fx.dispose(), 2000);
}
