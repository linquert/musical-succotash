/**
 * Connection Status Component
 * Visual feedback for connection quality and state
 */

class ConnectionStatus {
  constructor() {
    this.container = null;
    this.currentStatus = 'disconnected';
    this.isVisible = true;
    this.create();
  }

  create() {
    this.container = document.createElement('div');
    this.container.id = 'connection-status';
    this.container.className = 'connection-status';
    
    this.container.innerHTML = `
      <div class="status-indicator">
        <span class="status-dot"></span>
        <span class="status-text">Connecting...</span>
      </div>
      <div class="latency-indicator" style="display: none;"></div>
      <button class="status-close" title="Hide">×</button>
    `;
    
    // Add to body
    document.body.appendChild(this.container);
    
    // Setup close button
    const closeBtn = this.container.querySelector('.status-close');
    closeBtn.addEventListener('click', () => this.toggleVisibility());
  }

  update(status, data = {}) {
    this.currentStatus = status;
    const indicator = this.container.querySelector('.status-indicator');
    const dot = this.container.querySelector('.status-dot');
    const text = this.container.querySelector('.status-text');
    
    // Remove all status classes
    indicator.className = 'status-indicator';
    
    switch (status) {
      case 'connected':
        indicator.classList.add('connected');
        dot.style.background = '#4aff4a';
        text.textContent = 'Connected';
        
        // Auto-hide after 3 seconds if minimized
        if (!this.isVisible) {
          setTimeout(() => {
            if (this.currentStatus === 'connected') {
              this.container.style.opacity = '0.3';
            }
          }, 3000);
        }
        break;
        
      case 'reconnected':
        indicator.classList.add('reconnected');
        dot.style.background = '#4aff4a';
        text.textContent = 'Reconnected!';
        
        // Flash effect then return to connected
        setTimeout(() => {
          if (this.currentStatus === 'reconnected') {
            this.update('connected');
          }
        }, 2000);
        break;
        
      case 'disconnected':
        indicator.classList.add('disconnected');
        dot.style.background = '#ff4a4a';
        
        // Show reason if provided
        const reason = data.reason || 'Unknown';
        const friendlyReason = this.getFriendlyReason(reason);
        text.textContent = `Disconnected: ${friendlyReason}`;
        
        // Make sure it's visible
        this.container.style.opacity = '1';
        break;
        
      case 'reconnecting':
        indicator.classList.add('reconnecting');
        dot.style.background = '#fbff00';
        text.textContent = `Reconnecting... (${data.attempt || 0}/${data.max || 10})`;
        
        // Make sure it's visible
        this.container.style.opacity = '1';
        break;
        
      case 'failed':
        indicator.classList.add('failed');
        dot.style.background = '#ff4a4a';
        text.textContent = 'Connection failed. Please refresh.';
        
        // Make sure it's visible
        this.container.style.opacity = '1';
        break;
    }
  }

  getFriendlyReason(reason) {
    const reasonMap = {
      'io server disconnect': 'Server closed',
      'io client disconnect': 'Client closed',
      'ping timeout': 'Connection timeout',
      'transport close': 'Network error',
      'transport error': 'Network error'
    };
    
    return reasonMap[reason] || reason;
  }

  updateLatency(latency, quality) {
    const latencyEl = this.container.querySelector('.latency-indicator');
    
    // Show latency indicator
    latencyEl.style.display = 'block';
    latencyEl.textContent = `${latency}ms`;
    latencyEl.className = 'latency-indicator';
    
    switch (quality) {
      case 'excellent':
        latencyEl.classList.add('excellent');
        latencyEl.title = 'Excellent connection';
        break;
      case 'good':
        latencyEl.classList.add('good');
        latencyEl.title = 'Good connection';
        break;
      case 'poor':
        latencyEl.classList.add('poor');
        latencyEl.title = 'Poor connection';
        break;
      case 'bad':
        latencyEl.classList.add('bad');
        latencyEl.title = 'Bad connection';
        break;
    }
  }

  toggleVisibility() {
    this.isVisible = !this.isVisible;
    
    if (this.isVisible) {
      this.container.classList.remove('minimized');
      this.container.style.opacity = '1';
    } else {
      this.container.classList.add('minimized');
      // Keep slightly visible
      if (this.currentStatus === 'connected') {
        this.container.style.opacity = '0.3';
      }
    }
  }

  show() {
    this.container.style.display = 'flex';
    this.container.style.opacity = '1';
  }

  hide() {
    this.container.style.display = 'none';
  }

  destroy() {
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
  }
}

// Make available globally
if (typeof window !== 'undefined') {
  window.ConnectionStatus = ConnectionStatus;
}