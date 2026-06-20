// Formant Vox — web RNBO front end
// Loads the exported RNBO patch, builds minimal sliders + a kslider-style
// keyboard, and routes everything into the device.

let device = null;
let context = null;

// Parameters to surface in the UI, in the order shown in the Max patch.
// Only the top-level (public) params — the "poly/..." duplicates are the
// same parameters inside the polyphonic voice and are driven automatically.
const PARAM_ORDER = [
  "nPartials", "gain", "freq",
  "f1", "f2", "f3",
  "formantDepth", "formantQ", "bandwidth",
  "bright", "a", "r", "rev_dry",
];

// ---------- audio + device boot ----------
async function setup() {
  const WAContext = window.AudioContext || window.webkitAudioContext;
  context = new WAContext();

  const outputNode = context.createGain();
  outputNode.connect(context.destination);

  let patcher;
  try {
    const res = await fetch("patch.export.json");
    patcher = await res.json();
  } catch (e) {
    console.error("Could not load patch.export.json", e);
    alert("Could not load patch.export.json");
    return;
  }

  device = await RNBO.createDevice({ context, patcher });
  device.node.connect(outputNode);

  buildParams();
  buildKeyboard();

  document.getElementById("ui").hidden = false;
  document.getElementById("start-overlay").hidden = true;
}

// ---------- parameters ----------
function fmt(p, v) {
  const range = p.max - p.min;
  if (range <= 2.0001) return v.toFixed(2);
  if (range <= 50) return v.toFixed(1);
  return Math.round(v).toString();
}

function buildParams() {
  const panel = document.getElementById("params");
  panel.innerHTML = "";

  for (const id of PARAM_ORDER) {
    const p = device.parametersById.get(id);
    if (!p) continue;

    const row = document.createElement("div");
    row.className = "param";

    const label = document.createElement("label");
    label.textContent = id;

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = p.min;
    slider.max = p.max;
    slider.step = (p.max - p.min) / 1000;
    slider.value = p.value;

    const val = document.createElement("span");
    val.className = "val";
    val.textContent = fmt(p, p.value);

    slider.addEventListener("input", () => {
      const v = parseFloat(slider.value);
      p.value = v;
      val.textContent = fmt(p, v);
    });

    // keep UI in sync if the device changes a value internally
    p.changeEvent.subscribe((v) => {
      if (document.activeElement !== slider) slider.value = v;
      val.textContent = fmt(p, v);
    });

    row.append(label, slider, val);
    panel.appendChild(row);
  }
}

// ---------- MIDI note routing ----------
const activeNotes = new Set();

function sendNote(note, on) {
  if (!device) return;
  const status = on ? 144 : 128; // ch 1 note on/off
  const msg = [status, note, on ? 110 : 0];
  const ev = new RNBO.MIDIEvent(device.context.currentTime * 1000, 0, msg);
  device.scheduleEvent(ev);
}

function noteOn(note) {
  if (activeNotes.has(note)) return;
  activeNotes.add(note);
  sendNote(note, true);
  setKeyActive(note, true);
}

function noteOff(note) {
  if (!activeNotes.has(note)) return;
  activeNotes.delete(note);
  sendNote(note, false);
  setKeyActive(note, false);
}

// ---------- kslider keyboard ----------
const WHITE = [0, 2, 4, 5, 7, 9, 11];
const BLACK = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 }; // semitone -> index of white key it sits after
const OCTAVES = 2;
const WHITE_PER_OCT = 7;
let baseOctave = 3; // C3 = MIDI 48
const keyEls = new Map();

function baseMidi() {
  return (baseOctave + 1) * 12; // MIDI: C-1 = 0, so C3 = 48
}

function noteName(midi) {
  return "C" + (Math.floor(midi / 12) - 1);
}

function buildKeyboard() {
  const kb = document.getElementById("kslider");
  kb.innerHTML = "";
  keyEls.clear();

  const totalWhite = WHITE_PER_OCT * OCTAVES;
  const ww = 100 / totalWhite; // white key width in %

  // white keys
  for (let o = 0; o < OCTAVES; o++) {
    for (let i = 0; i < WHITE.length; i++) {
      const midi = baseMidi() + o * 12 + WHITE[i];
      const idx = o * WHITE_PER_OCT + i;
      const el = document.createElement("div");
      el.className = "wkey";
      el.style.left = idx * ww + "%";
      el.style.width = ww + "%";
      bindKey(el, midi);
      kb.appendChild(el);
      keyEls.set(midi, el);
    }
  }

  // black keys
  for (let o = 0; o < OCTAVES; o++) {
    for (const semi in BLACK) {
      const midi = baseMidi() + o * 12 + parseInt(semi);
      const afterWhite = o * WHITE_PER_OCT + BLACK[semi];
      const el = document.createElement("div");
      el.className = "bkey";
      el.style.width = ww * 0.62 + "%";
      el.style.left = (afterWhite + 1) * ww - (ww * 0.62) / 2 + "%";
      bindKey(el, midi);
      kb.appendChild(el);
      keyEls.set(midi, el);
    }
  }

  document.getElementById("oct-display").textContent = "C" + baseOctave;
}

function bindKey(el, midi) {
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    noteOn(midi);
  });
  el.addEventListener("pointerup", () => noteOff(midi));
  el.addEventListener("pointercancel", () => noteOff(midi));
  el.addEventListener("pointerleave", (e) => {
    if (e.buttons) noteOff(midi);
  });
  el.addEventListener("pointerenter", (e) => {
    if (e.buttons) noteOn(midi);
  });
}

function setKeyActive(midi, on) {
  const el = keyEls.get(midi);
  if (el) el.classList.toggle("active", on);
}

// octave buttons
document.getElementById("oct-up").addEventListener("click", () => {
  if (baseOctave < 7) { baseOctave++; buildKeyboard(); }
});
document.getElementById("oct-down").addEventListener("click", () => {
  if (baseOctave > 0) { baseOctave--; buildKeyboard(); }
});

// ---------- computer keyboard ----------
const KEYMAP = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5,
  KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12,
};

window.addEventListener("keydown", (e) => {
  if (e.repeat || !(e.code in KEYMAP)) return;
  noteOn(baseMidi() + KEYMAP[e.code]);
});
window.addEventListener("keyup", (e) => {
  if (!(e.code in KEYMAP)) return;
  noteOff(baseMidi() + KEYMAP[e.code]);
});

// ---------- start ----------
document.getElementById("start-btn").addEventListener("click", async () => {
  const btn = document.getElementById("start-btn");
  btn.disabled = true;
  btn.textContent = "loading…";
  try {
    await setup();
    if (context.state === "suspended") await context.resume();
  } catch (e) {
    console.error(e);
    btn.disabled = false;
    btn.textContent = "▶ click to start audio";
  }
});
