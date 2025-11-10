const axios = require('axios');

const API_URL = process.env.API_URL || 'http://localhost:3000';
const TOTAL_REQUESTS = parseInt(process.env.TOTAL_REQUESTS) || 1000;
const CONCURRENT_REQUESTS = parseInt(process.env.CONCURRENT) || 50;

console.log(`API URL: ${API_URL}`);
console.log(`Total Requests: ${TOTAL_REQUESTS}`);
console.log(`Concurrent Requests: ${CONCURRENT_REQUESTS}`);

async function sendRequest(requestNumber) {
  try {
    const response = await axios.post(`${API_URL}/api/task`, {
      message: `Test request ${requestNumber}`,
      data: {
        requestNumber,
        timestamp: new Date().toISOString()
      }
    });
    return {
      success: true,
      requestNumber,
      taskId: response.data.taskId
    };
  } catch (error) {
    return {
      success: false,
      requestNumber,
      error: error.message
    };
  }
}

async function sendBatch(startIndex, batchSize) {
  const promises = [];
  for (let i = 0; i < batchSize; i++) {
    promises.push(sendRequest(startIndex + i));
  }
  return Promise.all(promises);
}

async function runLoadTest() {
  console.log('Starting load test...\n');
  const startTime = Date.now();
  
  let successCount = 0;
  let failureCount = 0;
  
  for (let i = 0; i < TOTAL_REQUESTS; i += CONCURRENT_REQUESTS) {
    const batchSize = Math.min(CONCURRENT_REQUESTS, TOTAL_REQUESTS - i);
    const results = await sendBatch(i + 1, batchSize);
    
    results.forEach(result => {
      if (result.success) {
        console.log("result --.",result)
        successCount++;
      } else {
        failureCount++;
        console.error(`Request ${result.requestNumber} failed: ${result.error}`);
      }
    });
    
    const progress = ((i + batchSize) / TOTAL_REQUESTS * 100).toFixed(1);
    process.stdout.write(`\rProgress: ${progress}% (${successCount} success, ${failureCount} failures)`);
  }
  
  const endTime = Date.now();
  const duration = (endTime - startTime) / 1000;
  const requestsPerSecond = (TOTAL_REQUESTS / duration).toFixed(2);
  
  console.log('\n\nLoad test completed!');
  console.log('================================');
  console.log(`Total Requests: ${TOTAL_REQUESTS}`);
  console.log(`Successful: ${successCount}`);
  console.log(`Failed: ${failureCount}`);
  console.log(`Duration: ${duration.toFixed(2)} seconds`);
  console.log(`Requests/second: ${requestsPerSecond}`);
  console.log('================================\n');
  
  
  try {
    const statsResponse = await axios.get(`${API_URL}/api/stats`);
    console.log('API Gateway Stats:');
    console.log(JSON.stringify(statsResponse.data, null, 2));
  } catch (error) {
    console.error('Failed to fetch stats:', error.message);
  }
}

async function checkHealth() {
  try {
    console.log('Checking API health...');
    const response = await axios.get(`${API_URL}/health`);
    console.log('API is healthy:', response.data);
    console.log('');
    return true;
  } catch (error) {
    console.error('API health check failed:', error.message);
    console.error('   Make sure the system is running: docker compose up -d\n');
    return false;
  }
}

(async () => {
  const isHealthy = await checkHealth();
  if (!isHealthy) {
    process.exit(1);
  }
  
  await runLoadTest();
})();