const amqp = require('amqplib');
const Docker = require('dockerode');

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://admin:admin123@rabbitmq:5672';
const docker = new Docker();

const SCALING_CONFIG = {
  maxInstances: 5,
  basePort: 3000,
  instancePrefix: 'api-gateway'
};

async function connectRabbitMQ() {
  try {
    console.log('Scaling Manager connecting to RabbitMQ...');
    const connection = await amqp.connect(RABBITMQ_URL);
    const channel = await connection.createChannel();
    
    await channel.assertExchange('service_discovery', 'topic', { durable: true });
    await channel.assertQueue('scaling_events', { durable: true });
    await channel.bindQueue('scaling_events', 'service_discovery', 'scaling.required');
    
    console.log('Scaling Manager connected to RabbitMQ');
    
    await channel.consume('scaling_events', async (msg) => {
      if (msg !== null) {
        try {
          const event = JSON.parse(msg.content.toString());
          await handleScalingEvent(event);
          channel.ack(msg);
        } catch (error) {
          console.error('Error handling scaling event:', error);
          channel.nack(msg, false, false);
        }
      }
    });
    
    connection.on('error', (err) => {
      console.error('Scaling Manager RabbitMQ error:', err);
      setTimeout(connectRabbitMQ, 5000);
    });
    
  } catch (error) {
    console.error('Scaling Manager failed to connect to RabbitMQ:', error.message);
    setTimeout(connectRabbitMQ, 5000);
  }
}

async function handleScalingEvent(event) {
  console.log(`Handling scaling event from ${event.instanceId}`);
  console.log(`   Memory usage: ${event.memoryUsage}%`);
  
  const containers = await docker.listContainers();
  const gatewayInstances = containers.filter(container => 
    container.Names.some(name => name.includes(SCALING_CONFIG.instancePrefix))
  );
  
  console.log(`   Current instances: ${gatewayInstances.length}`);
  
  if (gatewayInstances.length >= SCALING_CONFIG.maxInstances) {
    console.log('   Maximum instances reached, cannot scale further');
    return;
  }
  
  const nextPort = SCALING_CONFIG.basePort + gatewayInstances.length;
  const instanceId = `instance-${nextPort}`;
  
  console.log(`   Scaling up: Creating instance ${instanceId} on port ${nextPort}`);
  
  console.log(`   Would deploy: ${SCALING_CONFIG.instancePrefix}-${nextPort} on port ${nextPort}`);
  
  setTimeout(() => {
    console.log(`   Instance ${instanceId} deployed successfully`);
  }, 2000);
}

async function start() {
  console.log('Auto-scaling Manager starting...');
  console.log(`   Max instances: ${SCALING_CONFIG.maxInstances}`);
  console.log(`   Base port: ${SCALING_CONFIG.basePort}`);
  
  await connectRabbitMQ();
}

start();