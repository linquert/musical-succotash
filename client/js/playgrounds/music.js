/**
 * MUSIC PLAYGROUND
 * A collaborative synthesizer and groovebox.
 * 
 * Architecture:
 * - MusicPlayground: Handles UI, Input events, Socket Sync, and Lifecycle.
 * - MusicPlaygroundSynth: Handles the Web Audio API, Sound Generation, and Sequencer Loop.
 */

class MusicPlayground {
    constructor(manager) {
        this.manager = manager;
        this.synth = null;
        
        // Anti-ghosting set for physical keyboard
        this.activePhysicalKeys = new Set();
        
        // Frequency Map (Standard Pitch 440Hz)
        this.keyboardMap = {
            'a': { f: 261.63, l: 'C' },  // C4
            'w': { f: 277.18, l: 'C#' },
            's': { f: 293.66, l: 'D' },
            'e': { f: 311.13, l: 'D#' },
            'd': { f: 329.63, l: 'E' },
            'f': { f: 349.23, l: 'F' },
            't': { f: 369.99, l: 'F#' },
            'g': { f: 392.00, l: 'G' },
            'y': { f: 415.30, l: 'G#' },
            'h': { f: 440.00, l: 'A' },
            'u': { f: 466.16, l: 'A#' },
            'j': { f: 493.88, l: 'B' },
            'k': { f: 523.25, l: 'C2' } // C5
        };

        // Song Presets (Frequencies and Timing)
// client/js/playgrounds/music.js -> constructor

this.presets = {
    'MEGALO': [
        { f: 293.66, l: 'D', t: 0 }, { f: 293.66, l: 'D', t: 150 }, 
        { f: 587.33, l: 'D2', t: 300 }, { f: 440.00, l: 'A', t: 450 },
        { f: 415.30, l: 'G#', t: 600 }, { f: 392.00, l: 'G', t: 750 },
        { f: 349.23, l: 'F', t: 900 }, { f: 293.66, l: 'D', t: 1050 },
        { f: 349.23, l: 'F', t: 1200 }, { f: 392.00, l: 'G', t: 1350 }
    ],
    '7NATION': [
        { f: 329.63, l: 'E', t: 0 }, { f: 329.63, l: 'E', t: 400 }, 
        { f: 392.00, l: 'G', t: 600 }, { f: 329.63, l: 'E', t: 800 },
        { f: 293.66, l: 'D', t: 1000 }, { f: 261.63, l: 'C', t: 1200 },
        { f: 246.94, l: 'B', t: 1400 }
    ],
    'BADGUY': [
        { f: 392.00, l: 'G', t: 0 }, { f: 392.00, l: 'G', t: 200 }, 
        { f: 329.63, l: 'E', t: 400 }, { f: 261.63, l: 'C', t: 600 },
        { f: 261.63, l: 'C', t: 800 }, { f: 261.63, l: 'C', t: 1000 }
    ]
};
    }

    // --- LIFECYCLE METHODS ---

    init() {
        console.log("🎹 Music Playground: Initializing...");
        
        // Initialize Audio Engine
        // Use the specific internal synth class, not the global one
        if (!this.synth) {
            this.synth = new MusicPlaygroundSynth();
        }

        this.renderUI();
        this.setupEventListeners();
    }

    destroy() {
        console.log("🎹 Music Playground: Shutting down...");
        
        // 1. Stop Audio
        if (this.synth) {
            this.synth.destroy();
            this.synth = null;
        }

        // 2. Remove Global Listeners
        if (this._keydownRef) window.removeEventListener('keydown', this._keydownRef);
        if (this._keyupRef) window.removeEventListener('keyup', this._keyupRef);
        if (this._sequencerRef) window.removeEventListener('sequencerStep', this._sequencerRef);

        // 3. Clear UI specific state
        this.activePhysicalKeys.clear();
    }

    // --- UI RENDERING ---

    renderUI() {
        // 1. Inject Presets into Header if missing
        const header = document.querySelector('#music-playground .playground-header');
        if (header && !document.getElementById('song-presets')) {
            const div = document.createElement('div');
            div.id = 'song-presets';
            div.className = 'preset-controls';
        div.innerHTML = `
            <span style="font-size:8px; margin-right:5px">LEARN:</span>
            <button class="btn-tiny" data-song="MEGALO">💀</button>
            <button class="btn-tiny" data-song="7NATION">🎸</button>
            <button class="btn-tiny" data-song="BADGUY">😈</button>
        `;
            // Insert before the close button
            header.insertBefore(div, header.lastElementChild);
            
            // Bind clicks
            div.querySelectorAll('.btn-tiny').forEach(btn => {
                btn.onclick = () => this.playPreset(btn.dataset.song);
            });
        }

        // 2. Render Piano Keys
        this.renderKeyboard();

        // 3. Render Sequencer Grid
        this.renderSequencer();
    }

    renderKeyboard() {
        const kb = document.getElementById('piano-keyboard');
        if (!kb) return;
        
        kb.innerHTML = '';
        
        // Convert map to array for rendering
        const keys = Object.values(this.keyboardMap);
        
        keys.forEach(note => {
            const key = document.createElement('div');
            key.className = `key ${note.l.includes('#') ? 'black-key' : ''}`;
            key.dataset.label = note.l;
            key.innerHTML = `<span>${note.l}</span>`;
            
            // Mouse Interaction
            key.onmousedown = () => this.triggerNote(note.f, note.l);
            
            kb.appendChild(key);
        });
    }

    renderSequencer() {
        const seq = document.getElementById('sequencer');
        if (!seq) return;
        
        seq.innerHTML = '';
        
        // 3 Rows (Hat, Snare, Kick) x 8 Columns
        for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 8; col++) {
                const step = document.createElement('div');
                const isActive = this.synth.tracks[row][col];
                
                step.className = `step ${isActive ? 'active' : ''}`;
                step.dataset.row = row;
                step.dataset.col = col;
                
                step.onclick = () => {
                    const newState = !this.synth.tracks[row][col];
                    this.synth.tracks[row][col] = newState;
                    step.classList.toggle('active', newState);
                    
                    // Sync with partner
                    this.manager.sendAction('music_control', { 
                        type: 'step', row, col, state: newState 
                    });
                };
                seq.appendChild(step);
            }
        }
    }

    // --- EVENT LISTENERS ---

    setupEventListeners() {
        // 1. Physical Keyboard Handlers (Stored as refs for removal)
        this._keydownRef = (e) => {
            if (e.target.tagName === 'INPUT') return; // Don't play while typing
            if (e.repeat) return; // Prevent machine-gun repetition
            
            const keyChar = e.key.toLowerCase();
            const data = this.keyboardMap[keyChar];
            
            if (data && !this.activePhysicalKeys.has(keyChar)) {
                this.activePhysicalKeys.add(keyChar);
                this.triggerNote(data.f, data.l);
                
                // Visual Press
                const el = document.querySelector(`.key[data-label="${data.l}"]`);
                if(el) el.classList.add('active-press');
            }
        };

        this._keyupRef = (e) => {
            const keyChar = e.key.toLowerCase();
            const data = this.keyboardMap[keyChar];
            
            if (data) {
                this.activePhysicalKeys.delete(keyChar);
                const el = document.querySelector(`.key[data-label="${data.l}"]`);
                if(el) el.classList.remove('active-press');
            }
        };

        window.addEventListener('keydown', this._keydownRef);
        window.addEventListener('keyup', this._keyupRef);

        // 2. Filter Knob
        const filterInput = document.getElementById('synth-filter');
        if (filterInput) {
            filterInput.oninput = (e) => {
                const val = parseInt(e.target.value);
                this.synth.setFilter(val);
                this.manager.sendAction('music_control', { type: 'filter', value: val });
            };
        }

        // 3. Scratch Disc
        const disc = document.getElementById('scratch-disc');
        if (disc) {
            let lastX = 0;
            let lastY = 0;
            
            disc.onmousemove = (e) => {
                if (e.buttons === 1) { // Left click held
                    // Calculate speed vector
                    const deltaX = Math.abs(e.clientX - lastX);
                    const deltaY = Math.abs(e.clientY - lastY);
                    const speed = deltaX + deltaY;
                    
                    // Visual Rotation
                    const rotation = e.clientX % 360;
                    disc.style.transform = `rotate(${rotation}deg)`;
                    
                    // Play Sound
                    this.synth.playScratch(speed);
                    
                    // Sync (Throttle heavily to prevent socket spam)
                    if (Math.random() > 0.5) { 
                        this.manager.sendAction('music_control', { 
                            type: 'scratch', value: rotation, speed: speed 
                        });
                    }
                    
                    lastX = e.clientX;
                    lastY = e.clientY;
                }
            };
        }

        // 4. Sequencer Visual Sync
        this._sequencerRef = (e) => {
            const currentStep = e.detail;
            const steps = document.querySelectorAll('.step');
            
            // Efficient DOM update
            for (let i = 0; i < steps.length; i++) {
                const col = parseInt(steps[i].dataset.col);
                if (col === currentStep) {
                    steps[i].classList.add('playing');
                } else {
                    steps[i].classList.remove('playing');
                }
            }
        };
        window.addEventListener('sequencerStep', this._sequencerRef);
    }

    // --- ACTIONS ---

    triggerNote(freq, label, isPartner = false) {
        if (!this.synth) return;
        
        this.synth.playTone(freq, isPartner);
        
        if (!isPartner) {
            this.manager.sendAction('music_note', { frequency: freq, label: label });
        } else {
            // Visual feedback for partner
            const key = document.querySelector(`.key[data-label="${label}"]`);
            if (key) {
                key.classList.add('partner-playing');
                setTimeout(() => key.classList.remove('partner-playing'), 200);
            }
        }
    }

// client/js/playgrounds/music.js

playPreset(name) {
    if (!this.presets[name]) return;
    
    console.log(`🎵 Auto-playing: ${name}`);

    // Clear any song currently playing
    if (this._presetTimeouts) {
        this._presetTimeouts.forEach(t => clearTimeout(t));
    }
    this._presetTimeouts = [];

    const song = this.presets[name];

    song.forEach(note => {
        const t = setTimeout(() => {
            // 1. Play the Sound
            this.triggerNote(note.f, note.l);

            // 2. Visual Highlight (The "Learning" part)
            const keyEl = document.querySelector(`.key[data-label="${note.l}"]`);
            if (keyEl) {
                keyEl.classList.add('demo-highlight');
                
                // Remove highlight after a short duration (length of the note)
                setTimeout(() => {
                    keyEl.classList.remove('demo-highlight');
                }, 200);
            }
        }, note.t);
        
        this._presetTimeouts.push(t);
    });
}

    // --- SOCKET HANDLER ---

    onMessage(type, data) {
        if (type === 'music_note') {
            this.triggerNote(data.frequency, data.label, true);
        }
        else if (type === 'music_control') {
            if (data.type === 'filter') {
                this.synth.setFilter(data.value);
                const knob = document.getElementById('synth-filter');
                if (knob) knob.value = data.value;
            }
            else if (data.type === 'step') {
                this.synth.tracks[data.row][data.col] = data.state;
                this.renderSequencer(); // Simple re-render to ensure state is visual
            }
            else if (data.type === 'scratch') {
                const disc = document.getElementById('scratch-disc');
                if (disc) disc.style.transform = `rotate(${data.value}deg)`;
                this.synth.playScratch(data.speed, true);
            }
        }
    }
}

/**
 * MUSIC PLAYGROUND SYNTH AUDIO ENGINE
 * Handles Web Audio API contexts, oscillators, and timing.
 * Renamed to avoid conflict with global RetroSynth
 */
class MusicPlaygroundSynth {
    constructor() {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioContext();
        
        // Master Dynamics Compressor (Prevents clipping when many sounds play)
        this.masterCompressor = this.ctx.createDynamicsCompressor();
        this.masterCompressor.threshold.setValueAtTime(-24, this.ctx.currentTime);
        this.masterCompressor.knee.setValueAtTime(30, this.ctx.currentTime);
        this.masterCompressor.ratio.setValueAtTime(12, this.ctx.currentTime);
        this.masterCompressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.masterCompressor.release.setValueAtTime(0.25, this.ctx.currentTime);
        this.masterCompressor.connect(this.ctx.destination);

        // Global Settings
        this.filterCutoff = 2000;
        this.waveform = 'square'; // square, sawtooth, triangle
        
        // Sequencer State
        // Row 0: Hat, Row 1: Snare, Row 2: Kick
        this.tracks = [
            new Array(8).fill(false),
            new Array(8).fill(false),
            new Array(8).fill(false)
        ];
        this.currentStep = 0;
        
        // Start Loop (150ms = approx 100 BPM 16th notes)
        this.loopId = setInterval(() => this.tick(), 150);
    }

    destroy() {
        clearInterval(this.loopId);
        if (this.ctx.state !== 'closed') {
            this.ctx.close();
        }
    }

    setFilter(val) {
        this.filterCutoff = val;
    }

    // --- SEQUENCER LOOP ---
    tick() {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        
        this.currentStep = (this.currentStep + 1) % 8;
        
        // Dispatch event for UI
        window.dispatchEvent(new CustomEvent('sequencerStep', { detail: this.currentStep }));
        
        const now = this.ctx.currentTime;
        
        if (this.tracks[0][this.currentStep]) this.playHiHat(now);
        if (this.tracks[1][this.currentStep]) this.playSnare(now);
        if (this.tracks[2][this.currentStep]) this.playKick(now);
    }

    // --- SYNTHESIS METHODS ---

    playTone(freq, isPartner = false) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        // Oscillator
        osc.type = this.waveform;
        osc.frequency.setValueAtTime(freq, now);

        // Filter (Lowpass for retro feel)
        filter.type = 'lowpass';
        filter.frequency.setTargetAtTime(this.filterCutoff, now, 0.1);

        // Envelope (ADSR)
        const volume = isPartner ? 0.08 : 0.15; // Partner is slightly quieter
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(volume, now + 0.02); // Attack
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5); // Decay/Release

        // Routing
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterCompressor);

        osc.start(now);
        osc.stop(now + 0.6);
    }

    playKick(time) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        
        osc.frequency.setValueAtTime(150, time);
        osc.frequency.exponentialRampToValueAtTime(0.01, time + 0.5);
        
        gain.gain.setValueAtTime(0.6, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + 0.5);
        
        osc.connect(gain);
        gain.connect(this.masterCompressor);
        
        osc.start(time);
        osc.stop(time + 0.5);
    }

    playSnare(time) {
        // White Noise Buffer
        const bufferSize = this.ctx.sampleRate * 0.2; // 200ms
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;
        
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = 1000;
        
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.3, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + 0.2);
        
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterCompressor);
        
        noise.start(time);
    }

    playHiHat(time) {
        // High frequency square wave acts like a metallic hat
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        
        osc.type = 'square';
        osc.frequency.setValueAtTime(8000, time);
        
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(7000, time);
        
        gain.gain.setValueAtTime(0.15, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
        
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterCompressor);
        
        osc.start(time);
        osc.stop(time + 0.1);
    }

    playScratch(speed, isPartner = false) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        
        // Pitch depends on mouse speed
        const freq = 200 + (Math.min(speed, 50) * 15);
        
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        osc.frequency.linearRampToValueAtTime(freq - 100, this.ctx.currentTime + 0.1);
        
        gain.gain.setValueAtTime(isPartner ? 0.1 : 0.2, this.ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.1);
        
        osc.connect(gain);
        gain.connect(this.masterCompressor);
        
        osc.start();
        osc.stop(this.ctx.currentTime + 0.15);
    }
}