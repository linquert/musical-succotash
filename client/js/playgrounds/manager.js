class PlaygroundManager {
    constructor(app) {
        this.app = app;
        this.activeGame = null;
this.gameRegistry = {
    'music': MusicPlayground,
    'draw': DrawPlayground // Add this
};
    }

    launch(gameType) {
        if (this.activeGame) this.activeGame.destroy();
        
        const GameClass = this.gameRegistry[gameType];
        if (GameClass) {
            this.activeGame = new GameClass(this);
            this.activeGame.init();
        }
    }

    // Called by app.js when a socket message arrives
handleIncoming(type, data) {
        if (!this.activeGame && type.startsWith('draw_')) {
            // Force open drawing playground if partner sends a drawing
            document.getElementById('draw-playground').style.display = 'flex';
            this.launch('draw');
        }
        
        if (this.activeGame) {
            this.activeGame.onMessage(type, data);
        }
    }

    // Called by the active game to send data to partner
    sendAction(type, data) {
        this.app.socket.emit('playground_action', { type, data });
    }

    close() {
        if (this.activeGame) this.activeGame.destroy();
        this.activeGame = null;
    }
}