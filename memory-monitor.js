const os = require('os');

class MemoryMonitor {
  constructor(options = {}) {
    this.highThreshold = options.highThreshold || 0.85;
    this.lowThreshold = options.lowThreshold || 0.75;
    this.checkInterval = options.checkInterval || 1000;
    this.isMemoryCritical = false;
    this.listeners = [];
  }

  getMemoryUsage() {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    return {
      used: usedMem,
      total: totalMem,
      free: freeMem,
      usageRatio: usedMem / totalMem
    };
  }

  startMonitoring() {
    setInterval(() => {
      const memory = this.getMemoryUsage();
      const wasCritical = this.isMemoryCritical;
      
      if (memory.usageRatio >= this.highThreshold && !this.isMemoryCritical) {
        this.isMemoryCritical = true;
        console.log(`Memory critical: ${(memory.usageRatio * 100).toFixed(2)}% used`);
        this.notifyListeners(true);
      } else if (memory.usageRatio <= this.lowThreshold && this.isMemoryCritical) {
        this.isMemoryCritical = false;
        console.log(`Memory recovered: ${(memory.usageRatio * 100).toFixed(2)}% used`);
        this.notifyListeners(false);
      }
    }, this.checkInterval);
  }

  onMemoryChange(listener) {
    this.listeners.push(listener);
  }

  notifyListeners(isCritical) {
    this.listeners.forEach(listener => listener(isCritical));
  }

  getStatus() {
    const memory = this.getMemoryUsage();
    return {
      ...memory,
      isCritical: this.isMemoryCritical,
      usagePercentage: (memory.usageRatio * 100).toFixed(2)
    };
  }
}

module.exports = MemoryMonitor;