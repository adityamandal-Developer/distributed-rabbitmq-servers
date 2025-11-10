const axios = require('axios');

const API_URL = process.env.API_URL || 'http://localhost:3000';

async function testThrottling() {
  console.log(' Testing Memory-Based Throttling System');
  console.log('=========================================\n');

  let consecutiveFailures = 0;
  let requestCount = 0;

  const monitorInterval = setInterval(async () => {
    try {
      const health = await axios.get(`${API_URL}/health`);
      const memory = health.data.memory;
      console.log(`[Monitor] Memory: ${memory.usage} | Critical: ${memory.isCritical} | Accepted: ${health.data.requestsAccepted} | Rejected: ${health.data.requestsRejected}`);
    } catch (error) {
      console.log('[Monitor] Health check failed');
    }
  }, 3000);

  const sendRequests = async () => {
    while (requestCount < 1000) {
      requestCount++;
      
      try {
        const response = await axios.post(`${API_URL}/api/task`, {
          test: 'memory-pressure',
          requestNumber: requestCount,
          timestamp: new Date().toISOString()
        });

        if (response.status === 202) {
          consecutiveFailures = 0;
          process.stdout.write('Accepted ');
        }

      } catch (error) {
        if (error.response && error.response.status === 503) {
          process.stdout.write('Paused ');
          consecutiveFailures++;
        } else {
          process.stdout.write('Failed ');
        }
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    clearInterval(monitorInterval);

    const stats = await axios.get(`${API_URL}/api/stats`);
    console.log('\n\nFinal Statistics:');
    console.log(JSON.stringify(stats.data, null, 2));
  };

  await sendRequests();
}

testThrottling();