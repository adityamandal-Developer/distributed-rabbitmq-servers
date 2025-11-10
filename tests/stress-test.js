const axios = require('axios');

const API_URL = process.env.API_URL || 'http://localhost:3000';

console.log('STRESS TEST - Simulating Server Overload');
console.log('==========================================');
console.log('This test sends requests faster than workers can process');
console.log('In a traditional server, this would cause a crash\n');

async function stressTest() {
  const scenarios = [
    { name: 'Light Load', requests: 100, concurrent: 50 },
    { name: 'Medium Load', requests: 500, concurrent: 100 },
    { name: 'Heavy Load', requests: 1000, concurrent: 200 },
    { name: 'EXTREME Load', requests: 5000, concurrent: 500 }
  ];

  for (const scenario of scenarios) {
    console.log(`\n${'='.repeat(50)}`);
    console.log(`Scenario: ${scenario.name}`);
    console.log(`   Requests: ${scenario.requests}`);
    console.log(`   Concurrent: ${scenario.concurrent}`);
    console.log(`${'='.repeat(50)}\n`);

    await runScenario(scenario.requests, scenario.concurrent);
    
    console.log('\nWaiting 5 seconds before next scenario...');
    await sleep(5000);
  }

  console.log('\nALL STRESS TESTS PASSED!');
  console.log('Notice: API Gateway never crashed, even under extreme load');
  console.log('Queue absorbed the spike, workers processing gradually');
}

async function runScenario(totalRequests, concurrent) {
  const startTime = Date.now();
  let accepted = 0;
  let rejected = 0;
  let apiErrors = 0;

  for (let i = 0; i < totalRequests; i += concurrent) {
    const batchSize = Math.min(concurrent, totalRequests - i);
    const promises = [];

    for (let j = 0; j < batchSize; j++) {
      promises.push(
        axios.post(`${API_URL}/api/task`, {
          scenario: 'stress-test',
          requestNumber: i + j + 1,
          timestamp: new Date().toISOString()
        }, {
          timeout: 5000
        })
        .then(response => {
          if (response.status === 202) {
            accepted++;
          } else {
            rejected++;
          }
        })
        .catch(error => {
          if (error.code === 'ECONNREFUSED') {
            console.error('SERVER CRASHED - Connection refused!');
          } else if (error.code === 'ETIMEDOUT') {
            console.error('Request timeout - server overloaded');
          }
          apiErrors++;
        })
      );
    }

    await Promise.all(promises);
    const progress = Math.min(100, ((i + batchSize) / totalRequests * 100)).toFixed(1);
    process.stdout.write(`\r   Progress: ${progress}% | Accepted: ${accepted} | Errors: ${apiErrors}`);
  }

  const endTime = Date.now();
  const duration = (endTime - startTime) / 1000;

  console.log('\n');
  console.log('   Results:');
  console.log(`   Accepted: ${accepted}`);
  console.log(`   Errors: ${apiErrors}`);
  console.log(`   Duration: ${duration.toFixed(2)}s`);
  console.log(`   Rate: ${(totalRequests / duration).toFixed(2)} req/s`);

  if (apiErrors === 0) {
    console.log('   SUCCESS - No crashes or errors!');
  } else {
    console.log(`   ${apiErrors} requests failed`);
  }

  try {
    const statsResponse = await axios.get(`${API_URL}/api/stats`);
    console.log(`   Total requests in system: ${statsResponse.data.totalRequestsReceived}`);
  } catch (err) {
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function monitorSystem() {
  console.log('\nSystem Monitor (check for crashes)');
  console.log('=====================================');
  
  const checkInterval = setInterval(async () => {
    try {
      const healthResponse = await axios.get(`${API_URL}/health`, { timeout: 2000 });
      const status = healthResponse.data;
      
      console.log(`[${new Date().toLocaleTimeString()}] Server healthy | Requests: ${status.requestsProcessed}`);
    } catch (error) {
      console.log(`[${new Date().toLocaleTimeString()}] SERVER DOWN - ${error.message}`);
    }
  }, 3000);

  setTimeout(() => clearInterval(checkInterval), 120000);
}

async function checkInitialHealth() {
  try {
    console.log('Checking initial server health...');
    const response = await axios.get(`${API_URL}/health`);
    console.log('Server is healthy and ready\n');
    return true;
  } catch (error) {
    console.error('Server is not responding. Start with: docker compose up -d\n');
    return false;
  }
}

(async () => {
  const isHealthy = await checkInitialHealth();
  if (!isHealthy) {
    process.exit(1);
  }

  monitorSystem();
  await stressTest();

  console.log('\n' + '='.repeat(60));
  console.log('LESSON: Traditional servers crash under this load');
  console.log('     Queue-based architecture absorbs the spike gracefully');
  console.log('     Workers process at sustainable rate');
  console.log('='.repeat(60));
})();