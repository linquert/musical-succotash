class DrawPlayground {
    constructor(manager) {
        this.manager = manager;
        this.currentColor = "#ffffff";
        this.resolution = 16;
        this.isSyncMode = true; // Default to Colab
        this.isDrawing = false;
        this.partnerMode = 'colab'; // Track what partner is doing
        
        this.palette = [
            "#000000", "#1D2B53", "#7E2553", "#008751",
            "#AB5236", "#5F574F", "#C2C3C7", "#FFF1E8",
            "#FF004D", "#FFA300", "#FFEC27", "#00E436",
            "#29ADFF", "#83769C", "#FF77A8", "#FFCCAA"
        ];
    }

    init() {
        this.renderUI();
        this.buildGrid();
        // Broadcast my initial state
        this.manager.sendAction('draw_mode_update', { isSync: this.isSyncMode });
    }

    renderUI() {
        const sidebar = document.querySelector('.draw-sidebar');
        // Added "Partner Status" indicator
        sidebar.innerHTML = `
            <div class="control-group">
                <div class="tool-label">CONNECTION</div>
                <div class="mode-switch">
                    <button id="mode-colab" class="mode-btn active">LIVE</button>
                    <button id="mode-solo" class="mode-btn">SOLO</button>
                </div>
                <div id="partner-status" class="status-indicator online">Partner is here</div>
            </div>

            <div class="control-group">
                <div class="tool-label">GRID SIZE</div>
                <select id="draw-res" class="retro-select">
                    <option value="16" selected>16 x 16</option>
                    <option value="32">32 x 32</option>
                </select>
            </div>

            <div class="control-group">
                <div class="tool-label">PALETTE</div>
                <div class="palette-grid" id="palette-container"></div>
            </div>

            <div class="tool-row">
                <button id="send-art-btn" class="btn-primary" style="display:none">📤 SEND TO CHAT</button>
                <button id="clear-draw-btn" class="btn-secondary">🗑️ WIPE BOARD</button>
            </div>
        `;

        // Render Palette (Same as before)
        const pContainer = document.getElementById('palette-container');
        this.palette.forEach(c => {
            const div = document.createElement('div');
            div.className = 'p-color';
            div.style.backgroundColor = c;
            if (c === this.currentColor) div.classList.add('active');
            div.onclick = () => {
                this.currentColor = c;
                document.querySelectorAll('.p-color').forEach(el => el.classList.remove('active'));
                div.classList.add('active');
            };
            pContainer.appendChild(div);
        });

        this.setupListeners();
        this.updateModeUI();
    }

    setupListeners() {
        document.getElementById('mode-colab').onclick = () => this.setMode(true);
        document.getElementById('mode-solo').onclick = () => this.setMode(false);
        
        document.getElementById('send-art-btn').onclick = () => this.shareArt();
        
        document.getElementById('clear-draw-btn').onclick = () => {
            if (this.isSyncMode && !confirm("This wipes the board for BOTH players. Sure?")) return;
            this.clearGrid();
            if (this.isSyncMode) this.manager.sendAction('draw_clear');
        };

        window.onmouseup = () => this.isDrawing = false;
    }

    buildGrid() {
        // (Same grid building logic as before)
        const grid = document.getElementById('pixel-grid');
        grid.style.gridTemplateColumns = `repeat(${this.resolution}, 1fr)`;
        grid.style.gridTemplateRows = `repeat(${this.resolution}, 1fr)`;
        grid.innerHTML = '';
        for (let i = 0; i < this.resolution * this.resolution; i++) {
            const p = document.createElement('div');
            p.className = 'pixel';
            p.dataset.index = i;
            p.onmousedown = () => { this.isDrawing = true; this.paint(p); };
            p.onmouseenter = () => { if(this.isDrawing) this.paint(p); };
            grid.appendChild(p);
        }
    }

    // --- LOGIC CORRECTIONS ---

    setMode(isSync) {
        this.isSyncMode = isSync;
        
        // Notify Partner of my state change
        this.manager.sendAction('draw_mode_update', { isSync: isSync });
        
        this.updateModeUI();
    }

    updateModeUI() {
        const colabBtn = document.getElementById('mode-colab');
        const soloBtn = document.getElementById('mode-solo');
        const sendBtn = document.getElementById('send-art-btn');
        const grid = document.getElementById('pixel-grid');

        if (this.isSyncMode) {
            colabBtn.classList.add('active');
            soloBtn.classList.remove('active-solo');
            sendBtn.style.display = 'none'; 
            grid.style.borderColor = "var(--retro-white)";
        } else {
            colabBtn.classList.remove('active');
            soloBtn.classList.add('active-solo');
            sendBtn.style.display = 'block'; 
            grid.style.borderColor = "#ff914a"; 
        }
    }

    paint(pixel) {
        pixel.style.backgroundColor = this.currentColor;
        // Only broadcast if *I* am in colab mode
        if (this.isSyncMode) {
            this.manager.sendAction('draw_pixel', { 
                index: pixel.dataset.index, 
                color: this.currentColor 
            });
        }
    }

    shareArt() {
        const pixels = Array.from(document.querySelectorAll('.pixel')).map(p => p.style.backgroundColor);
        // Send 'share_art' which app.js intercepts
        this.manager.sendAction('share_art', { 
            pixels, 
            res: this.resolution 
        });
        alert("Art sent to chat!");
    }

    loadSnapshot(pixels, resolution) {
        // Loading art forces Solo mode initially to prevent overwriting partner's view immediately
        if (this.isSyncMode) {
            if(confirm("Loading this art will overwrite the live board. Continue?")) {
                this.manager.sendAction('draw_full_snapshot', { pixels, res: resolution });
            } else {
                return;
            }
        }
        
        this.resolution = resolution;
        this.buildGrid(); // Rebuilds grid based on new res
        const domPixels = document.querySelectorAll('.pixel');
        
        pixels.forEach((color, i) => {
            if (domPixels[i]) domPixels[i].style.backgroundColor = color;
        });
    }

    clearGrid() {
        document.querySelectorAll('.pixel').forEach(p => p.style.backgroundColor = 'transparent');
    }

    // --- INCOMING SOCKET HANDLER ---

    onMessage(type, data) {
        // 1. Handle Partner Mode Changes
        if (type === 'draw_mode_update') {
            const statusEl = document.getElementById('partner-status');
            if (data.isSync) {
                this.partnerMode = 'colab';
                statusEl.textContent = "Partner is LIVE";
                statusEl.className = "status-indicator online";
            } else {
                this.partnerMode = 'solo';
                statusEl.textContent = "Partner went SOLO";
                statusEl.className = "status-indicator offline";
            }
            return;
        }

        // 2. Logic: If *I* am in Solo, ignore incoming pixels
        if (!this.isSyncMode) return;

        // 3. Logic: If Partner is in Solo (but I am Colab), I shouldn't receive pixels anyway, 
        // but if a stray one comes, we process it.

        if (type === 'draw_pixel') {
            const p = document.querySelector(`.pixel[data-index="${data.index}"]`);
            if (p) p.style.backgroundColor = data.color;
        }
        if (type === 'draw_clear') this.clearGrid();
        if (type === 'draw_full_snapshot') {
            this.resolution = data.res;
            this.buildGrid();
            const domPixels = document.querySelectorAll('.pixel');
            data.pixels.forEach((color, i) => {
                if (domPixels[i]) domPixels[i].style.backgroundColor = color;
            });
        }
    }

    destroy() { window.onmouseup = null; }
}