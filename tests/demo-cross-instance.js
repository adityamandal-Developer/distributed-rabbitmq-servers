const axios = require('axios');

const INSTANCE_3000_EXTERNAL = 'http://localhost:3000';
const INSTANCE_3001_EXTERNAL = 'http://localhost:3001';
const INSTANCE_3000_INTERNAL = 'http://api-gateway-3000:3000';
const INSTANCE_3001_INTERNAL = 'http://api-gateway-3001:3001';

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function demoCrossInstanceCommunication() {
  console.log('DEMO: Cross-Instance Request-Response Correlation');
  console.log('====================================================\n');

  console.log('1. Sending search request to instance 3000...');
  const searchId = `search-${Date.now()}`;
  
  const searchPromise = axios.post(`${INSTANCE_3000_EXTERNAL}/search`, {
    id: searchId,
    data: { 
      query: 'test query', 
      timestamp: new Date().toISOString(),
      test: 'cross-instance'
    }
  }, { timeout: 35000 }).then(response => {
    console.log('Search response received:', {
      success: response.data.success,
      instance: response.data.instance,
      instanceRequestId: response.data.instanceRequestId,
      message: response.data.message
    });
    return response.data;
  }).catch(error => {
    console.log('Search failed:', error.response?.data || error.message);
    return null;
  });

  console.log(`2. Waiting 3 seconds then sending on_search to instance 3001 for ID: ${searchId}...`);
  await sleep(3000);
  
  console.log('3. Sending on_search response to instance 3001...');
  
  try {
    const onSearchResponse = await axios.post(`${INSTANCE_3001_EXTERNAL}/on_search`, {
      id: searchId,
      data: { 
        results: ['result1', 'result2', 'result3'],
        count: 3,
        source: 'external-service',
        deliveredTo: 'instance-3001',
        forwarded: true,
        timestamp: new Date().toISOString()
      }
    });
    
    console.log('On_search response:', onSearchResponse.data);
  } catch (error) {
    console.log('On_search failed:', error.response?.data || error.message);
  }

  console.log('4. Waiting for search request to complete...');
  const searchResult = await searchPromise;

  console.log('\n5. Verification:');
  try {
    const health3000 = await axios.get(`${INSTANCE_3000_EXTERNAL}/health`);
    const health3001 = await axios.get(`${INSTANCE_3001_EXTERNAL}/health`);
    
    console.log(`Instance 3000 pending requests: ${health3000.data.pendingRequests}`);
    console.log(`Instance 3001 pending requests: ${health3001.data.pendingRequests}`);
    
    if (searchResult && searchResult.success) {
      console.log('SUCCESS: Cross-instance delivery worked!');
      console.log('   Search request on 3000 received response via 3001');
      console.log('   Data received:', JSON.stringify(searchResult.data, null, 2));
    } else {
      console.log('FAILED: Cross-instance delivery did not work');
      
      try {
        const response3000 = await axios.get(`${INSTANCE_3000_EXTERNAL}/responses/${searchId}`);
        console.log('Response found in 3000:', JSON.stringify(response3000.data, null, 2));
      } catch (e) {
        console.log('No response found in 3000');
      }
      
      try {
        const response3001 = await axios.get(`${INSTANCE_3001_EXTERNAL}/responses/${searchId}`);
        console.log('Response found in 3001:', JSON.stringify(response3001.data, null, 2));
      } catch (e) {
        console.log('No response found in 3001');
      }
    }
    
  } catch (error) {
    console.log('Verification error:', error.message);
  }
}

async function demoSameInstance() {
  console.log('\n\nSCENARIO 2: Same-instance delivery');
  console.log('====================================');
  
  const searchId = `same-instance-${Date.now()}`;
  
  console.log(`1. Sending search to 3000 with ID: ${searchId}`);
  
  const searchPromise = axios.post(`${INSTANCE_3000_EXTERNAL}/search`, {
    id: searchId,
    data: { query: 'same instance test' }
  }, { timeout: 35000 }).then(response => {
    console.log('Search response received from:', response.data.instance);
    return response.data;
  }).catch(error => {
    console.log('Search failed:', error.response?.data?.message || error.message);
    return null;
  });

  await sleep(2000);
  
  console.log(`2. Sending on_search to 3000 with ID: ${searchId}`);
  await axios.post(`${INSTANCE_3000_EXTERNAL}/on_search`, {
    id: searchId,
    data: { results: ['direct delivery'], source: 'same-instance' }
  });

  const result = await searchPromise;
  if (result && result.success) {
    console.log('Same-instance delivery completed');
    console.log('   Data:', JSON.stringify(result.data, null, 2));
  }
}

async function checkInstances() {
  try {
    console.log('Checking instances...');
    const health3000 = await axios.get(`${INSTANCE_3000_EXTERNAL}/health`);
    const health3001 = await axios.get(`${INSTANCE_3001_EXTERNAL}/health`);
    
    console.log(`Instance 3000: ${health3000.data.status} (${health3000.data.instance})`);
    console.log(`Instance 3001: ${health3001.data.status} (${health3001.data.instance})`);
    return true;
  } catch (error) {
    console.log('Instances not ready. Please start with:');
    console.log('   docker compose up api-gateway-3000 api-gateway-3001');
    return false;
  }
}

(async () => {
  console.log('Starting Demo: Cross-Instance Communication');
  console.log('==============================================\n');
  
  const instancesReady = await checkInstances();
  if (!instancesReady) {
    process.exit(1);
  }

  await sleep(2000);
  
  await demoCrossInstanceCommunication();
  await demoSameInstance();
  
  console.log('\nDemo completed!');
})();