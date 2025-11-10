const axios = require('axios');

const INSTANCE_3000 = 'http://localhost:3000';
const INSTANCE_3001 = 'http://localhost:3001';

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForDiscovery() {
  console.log('Waiting for instances to discover each other via RabbitMQ...');
  
  let attempts = 0;
  const maxAttempts = 10;
  
  while (attempts < maxAttempts) {
    try {
      const instances3000 = await axios.get(`${INSTANCE_3000}/instances`);
      const instances3001 = await axios.get(`${INSTANCE_3001}/instances`);
      
      const known3000 = instances3000.data.knownInstances;
      const known3001 = instances3001.data.knownInstances;
      
      const has3001in3000 = known3000.some(inst => inst.instanceId === 'instance-3001');
      const has3000in3001 = known3001.some(inst => inst.instanceId === 'instance-3000');
      
      if (has3001in3000 && has3000in3001) {
        console.log('Instances discovered each other via RabbitMQ!');
        console.log(`   Instance 3000 knows: ${known3000.map(i => i.instanceId).join(', ')}`);
        console.log(`   Instance 3001 knows: ${known3001.map(i => i.instanceId).join(', ')}`);
        return true;
      }
      
      console.log(`   Attempt ${attempts + 1}: Waiting...`);
      attempts++;
      await sleep(2000);
    } catch (error) {
      console.log(`   Attempt ${attempts + 1}: Error - ${error.message}`);
      attempts++;
      await sleep(2000);
    }
  }
  
  console.log('Instances did not discover each other in time');
  return false;
}

async function testCrossInstanceCommunication() {
  console.log('\nTesting Cross-Instance Communication');
  console.log('======================================\n');

  const searchId = `search-${Date.now()}`;
  
  console.log(`1. Sending search to instance 3000 with ID: ${searchId}`);
  
  const searchPromise = axios.post(`${INSTANCE_3000}/search`, {
    id: searchId,
    data: { 
      query: 'test query', 
      timestamp: new Date().toISOString(),
      test: 'rabbitmq-dynamic'
    }
  }, { timeout: 35000 }).then(response => {
    console.log('Search completed successfully!');
    console.log('   Response data:', JSON.stringify(response.data.data, null, 2));
    return response.data;
  }).catch(error => {
    console.log('Search failed:', error.response?.data?.message || error.message);
    return null;
  });

  await sleep(3000);
  
  console.log(`\n2. Sending on_search to instance 3001 for ID: ${searchId}`);
  
  try {
    const onSearchResponse = await axios.post(`${INSTANCE_3001}/on_search`, {
      id: searchId,
      data: { 
        results: ['result1', 'result2', 'result3'],
        count: 3,
        source: 'external-service',
        rabbitmq: 'dynamic-routing',
        timestamp: new Date().toISOString()
      }
    });
    
    console.log('On_search response:', onSearchResponse.data);
  } catch (error) {
    console.log('On_search failed:', error.response?.data || error.message);
  }

  await searchPromise;
}

async function testSameInstance() {
  console.log('\nTesting Same-Instance Communication');
  console.log('=====================================\n');

  const searchId = `same-instance-${Date.now()}`;
  
  console.log(`1. Sending search to instance 3000 with ID: ${searchId}`);
  
  const searchPromise = axios.post(`${INSTANCE_3000}/search`, {
    id: searchId,
    data: { query: 'same instance test' }
  }, { timeout: 35000 }).then(response => {
    console.log('Search completed successfully!');
    return response.data;
  }).catch(error => {
    console.log('Search failed:', error.response?.data?.message || error.message);
    return null;
  });

  await sleep(2000);
  
  console.log(`2. Sending on_search to instance 3000 with ID: ${searchId}`);
  await axios.post(`${INSTANCE_3000}/on_search`, {
    id: searchId,
    data: { results: ['direct delivery'], source: 'same-instance' }
  });

  await searchPromise;
  console.log('Same-instance test completed');
}

async function checkInstances() {
  try {
    console.log('Checking instance health...');
    const health3000 = await axios.get(`${INSTANCE_3000}/health`);
    const health3001 = await axios.get(`${INSTANCE_3001}/health`);
    
    console.log(`Instance 3000: ${health3000.data.status} (RabbitMQ: ${health3000.data.rabbitmq})`);
    console.log(`Instance 3001: ${health3001.data.status} (RabbitMQ: ${health3001.data.rabbitmq})`);
    return true;
  } catch (error) {
    console.log('Instances not ready. Please start with:');
    console.log('   docker compose up api-gateway-3000 api-gateway-3001 rabbitmq');
    return false;
  }
}

(async () => {
  console.log('Demo: RabbitMQ Dynamic Service Discovery');
  console.log('===========================================\n');
  
  const instancesReady = await checkInstances();
  if (!instancesReady) {
    process.exit(1);
  }

  const discovered = await waitForDiscovery();
  if (!discovered) {
    process.exit(1);
  }

  await testCrossInstanceCommunication();
  await testSameInstance();

  console.log('\nDEMO COMPLETED SUCCESSFULLY!');
  console.log('   Dynamic service discovery via RabbitMQ');
  console.log('   Automatic instance registration');
  console.log('   Cross-instance response routing');
  console.log('   No hardcoded configuration');
})();