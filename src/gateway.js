const express = require('express');
const amqp = require('amqplib');
const { v4: uuidv4 } = require('uuid');
const morgan = require('morgan');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;
const INSTANCE_ID = process.env.INSTANCE_ID || `instance-${PORT}`;
const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://admin:admin123@rabbitmq:5672';

const SERVICE_DISCOVERY_EXCHANGE = 'service_discovery';
const RESPONSE_ROUTING_EXCHANGE = 'response_routing';

let channel = null;
let connection = null;

const knownInstances = new Map();
const pendingRequests = new Map();
const responseData = new Map();

app.use(express.json());
app.use(morgan('dev'));

async function connectRabbitMQ() {
  try {
    console.log(`[${INSTANCE_ID}] Connecting to RabbitMQ...`);
    connection = await amqp.connect(RABBITMQ_URL);
    channel = await connection.createChannel();
    
    await channel.assertExchange(SERVICE_DISCOVERY_EXCHANGE, 'fanout', { durable: true });
    await channel.assertExchange(RESPONSE_ROUTING_EXCHANGE, 'direct', { durable: true });
    
    console.log(`[${INSTANCE_ID}] Connected to RabbitMQ`);
    
    await startConsuming();
    
    await registerInstance();
    
    startHeartbeat();
    
    connection.on('error', (err) => {
      console.error(`[${INSTANCE_ID}] RabbitMQ connection error:`, err);
      setTimeout(connectRabbitMQ, 5000);
    });
    
    connection.on('close', () => {
      console.log(`[${INSTANCE_ID}] RabbitMQ connection closed. Reconnecting...`);
      setTimeout(connectRabbitMQ, 5000);
    });
    
  } catch (error) {
    console.error(`[${INSTANCE_ID}] Failed to connect to RabbitMQ:`, error.message);
    setTimeout(connectRabbitMQ, 5000);
  }
}

async function registerInstance() {
  if (!channel) return;
  
  const instanceInfo = {
    instanceId: INSTANCE_ID,
    port: PORT,
    timestamp: new Date().toISOString(),
    action: 'registered'
  };
  
  channel.publish(SERVICE_DISCOVERY_EXCHANGE, '', 
    Buffer.from(JSON.stringify(instanceInfo))
  );
  
  console.log(`[${INSTANCE_ID}] Registered with service discovery`);
}

async function startConsuming() {
  if (!channel) return;
  
  const discoveryQueue = `discovery.${INSTANCE_ID}`;
  await channel.assertQueue(discoveryQueue, { durable: true, autoDelete: true });
  await channel.bindQueue(discoveryQueue, SERVICE_DISCOVERY_EXCHANGE, '');
  
  await channel.consume(discoveryQueue, (msg) => {
    if (msg !== null) {
      try {
        const instanceInfo = JSON.parse(msg.content.toString());
        handleInstanceDiscovery(instanceInfo);
        channel.ack(msg);
      } catch (error) {
        console.error(`[${INSTANCE_ID}] Error processing discovery:`, error);
        channel.nack(msg, false, false);
      }
    }
  });
  
  const instanceQueue = `instance.${INSTANCE_ID}`;
  await channel.assertQueue(instanceQueue, { durable: true, autoDelete: true });
  await channel.bindQueue(instanceQueue, RESPONSE_ROUTING_EXCHANGE, INSTANCE_ID);
  
  await channel.consume(instanceQueue, (msg) => {
    if (msg !== null) {
      try {
        const response = JSON.parse(msg.content.toString());
        handleForwardedResponse(response);
        channel.ack(msg);
      } catch (error) {
        console.error(`[${INSTANCE_ID}] Error processing forwarded response:`, error);
        channel.nack(msg, false, false);
      }
    }
  });
}

function handleInstanceDiscovery(instanceInfo) {
  if (instanceInfo.instanceId === INSTANCE_ID) return;
  
  knownInstances.set(instanceInfo.instanceId, {
    ...instanceInfo,
    lastSeen: Date.now()
  });
  
  console.log(`[${INSTANCE_ID}] Discovered instance: ${instanceInfo.instanceId}`);
}

function handleForwardedResponse(response) {
  const { searchId, data, sourceInstance } = response;
  
  console.log(`[${INSTANCE_ID}] Received forwarded response for: ${searchId} from ${sourceInstance}`);
  
  if (pendingRequests.has(searchId)) {
    const resolve = pendingRequests.get(searchId);
    resolve(data);
    pendingRequests.delete(searchId);
    console.log(`[${INSTANCE_ID}] Delivered forwarded response for: ${searchId}`);
  } else {
    console.log(`[${INSTANCE_ID}] No pending request for forwarded ID: ${searchId}`);
    responseData.set(searchId, {
      data,
      timestamp: new Date().toISOString(),
      receivedBy: INSTANCE_ID,
      forwardedFrom: sourceInstance
    });
  }
}

function startHeartbeat() {
  setInterval(() => {
    if (!channel) return;
    
    const heartbeat = {
      instanceId: INSTANCE_ID,
      timestamp: new Date().toISOString(),
      pendingRequests: pendingRequests.size
    };
    
    channel.publish(SERVICE_DISCOVERY_EXCHANGE, '', 
      Buffer.from(JSON.stringify(heartbeat))
    );
    
    const now = Date.now();
    for (const [instanceId, info] of knownInstances.entries()) {
      if (now - info.lastSeen > 60000) {
        console.log(`[${INSTANCE_ID}] Removing stale instance: ${instanceId}`);
        knownInstances.delete(instanceId);
      }
    }
  }, 15000);
}

function generateRequestId(searchId) {
  return `${searchId}-${INSTANCE_ID}`;
}

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    instance: INSTANCE_ID,
    port: PORT,
    rabbitmq: channel ? 'connected' : 'disconnected',
    pendingRequests: pendingRequests.size,
    knownInstances: Array.from(knownInstances.keys()),
    totalKnownInstances: knownInstances.size
  });
});

app.post('/search', async (req, res) => {
  const requestId = uuidv4();
  const { id, data } = req.body;
  
  if (!id) {
    return res.status(400).json({ error: 'ID is required' });
  }

  const instanceRequestId = generateRequestId(id);
  
  console.log(`[${INSTANCE_ID}] Search request - ID: ${id}, Instance ID: ${instanceRequestId}`);

  const requestPromise = new Promise((resolve) => {
    pendingRequests.set(instanceRequestId, resolve);
  });

  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => {
      if (pendingRequests.has(instanceRequestId)) {
        pendingRequests.delete(instanceRequestId);
        reject(new Error('Response timeout - no on_search received'));
      }
    }, 30000);
  });

  try {
    console.log(`[${INSTANCE_ID}] Waiting for on_search for ID: ${instanceRequestId}`);
    const result = await Promise.race([requestPromise, timeoutPromise]);
    console.log(`[${INSTANCE_ID}] Search completed for ID: ${instanceRequestId}`);
    
    res.json({
      success: true,
      requestId,
      searchId: id,
      instanceRequestId,
      instance: INSTANCE_ID,
      data: result,
      message: 'Search completed successfully'
    });
    
  } catch (error) {
    console.log(`[${INSTANCE_ID}] Search failed for ID: ${instanceRequestId}: ${error.message}`);
    res.status(504).json({
      success: false,
      requestId,
      searchId: id,
      instanceRequestId,
      error: error.message,
      message: 'Search timeout - no response received'
    });
  }
});

app.post('/on_search', async (req, res) => {
  const { id, data } = req.body;
  
  if (!id) {
    return res.status(400).json({ error: 'ID is required' });
  }

  console.log(`[${INSTANCE_ID}] On_search received for ID: ${id}`);

  responseData.set(id, {
    data,
    timestamp: new Date().toISOString(),
    receivedBy: INSTANCE_ID
  });

  const ourInstanceRequestId = `${id}-${INSTANCE_ID}`;
  if (pendingRequests.has(ourInstanceRequestId)) {
    console.log(`[${INSTANCE_ID}] Found OUR pending request: ${ourInstanceRequestId}`);
    const resolve = pendingRequests.get(ourInstanceRequestId);
    resolve(data);
    pendingRequests.delete(ourInstanceRequestId);
    
    return res.json({ 
      status: 'delivered', 
      instance: INSTANCE_ID,
      message: 'Response delivered to same instance'
    });
  }

  let delivered = false;
  
  for (const [instanceId] of knownInstances) {
    const instanceRequestId = `${id}-${instanceId}`;

    if (pendingRequests.has(instanceRequestId)) {
      console.log(`[${INSTANCE_ID}] Found pending request for ${instanceId}: ${instanceRequestId}`);
      const resolve = pendingRequests.get(instanceRequestId);
      resolve(data);
      pendingRequests.delete(instanceRequestId);
      delivered = true;
      break;
    }

    if (instanceId !== INSTANCE_ID && channel) {
      try {
        console.log(`   [${INSTANCE_ID}] Forwarding to ${instanceId} via RabbitMQ...`);
        
        const forwardMessage = {
          searchId: instanceRequestId,
          data,
          sourceInstance: INSTANCE_ID,
          timestamp: new Date().toISOString()
        };
        
        channel.publish(RESPONSE_ROUTING_EXCHANGE, instanceId, 
          Buffer.from(JSON.stringify(forwardMessage))
        );
        
        delivered = true;
        console.log(`   [${INSTANCE_ID}] Successfully forwarded to ${instanceId}`);
        break;
      } catch (error) {
        console.log(`   [${INSTANCE_ID}] Failed to forward to ${instanceId}: ${error.message}`);
      }
    }
  }

  if (delivered) {
    res.json({ 
      status: 'delivered', 
      instance: INSTANCE_ID,
      message: 'Response delivered to correct instance'
    });
  } else {
    console.log(`[${INSTANCE_ID}] Storing response for ID: ${id}`);
    res.json({ 
      status: 'stored', 
      instance: INSTANCE_ID,
      message: 'Response stored - no active search found'
    });
  }
});

app.get('/instances', (req, res) => {
  const instances = Array.from(knownInstances.values()).map(instance => ({
    instanceId: instance.instanceId,
    port: instance.port,
    lastSeen: instance.lastSeen,
    status: 'active'
  }));
  
  res.json({
    currentInstance: INSTANCE_ID,
    knownInstances: instances
  });
});

app.get('/responses/:id', (req, res) => {
  const { id } = req.params;
  const response = responseData.get(id);
  
  if (response) {
    res.json(response);
  } else {
    res.status(404).json({ error: 'Response not found' });
  }
});

app.get('/pending', (req, res) => {
  const pending = Array.from(pendingRequests.keys());
  
  res.json({
    instance: INSTANCE_ID,
    pendingRequests: pending,
    totalPending: pendingRequests.size
  });
});

process.on('SIGTERM', async () => {
  console.log(`[${INSTANCE_ID}] SIGTERM received, shutting down gracefully...`);
  if (channel) await channel.close();
  if (connection) await connection.close();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log(`[${INSTANCE_ID}] SIGINT received, shutting down gracefully...`);
  if (channel) await channel.close();
  if (connection) await connection.close();
  process.exit(0);
});

async function start() {
  await connectRabbitMQ();
  
  app.listen(PORT, () => {
    console.log(`API Gateway ${INSTANCE_ID} running on port ${PORT}`);
    console.log(`Health: http://localhost:${PORT}/health`);
    console.log(`Search: POST http://localhost:${PORT}/search`);
    console.log(`On_search: POST http://localhost:${PORT}/on_search`);
    console.log(`Instances: http://localhost:${PORT}/instances`);
  });
}

start();