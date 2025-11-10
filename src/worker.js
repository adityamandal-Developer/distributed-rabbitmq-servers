const amqp = require('amqplib');

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://admin:admin123@localhost:5672';
const WORKER_ID = process.env.WORKER_ID || 'worker-unknown';
const QUEUE_NAME = 'task_queue';

let channel = null;
let connection = null;
let tasksProcessed = 0;

async function processTask(task) {
  console.log(`[${WORKER_ID}] Processing task ${task.id} (Request #${task.requestNumber})`);
  
  const processingTime = Math.floor(Math.random() * 1000) + 500;
  await new Promise(resolve => setTimeout(resolve, processingTime));
  
  tasksProcessed++;
  console.log(`[${WORKER_ID}] Completed task ${task.id} in ${processingTime}ms (Total: ${tasksProcessed})`);
  
  return {
    taskId: task.id,
    workerId: WORKER_ID,
    processingTime,
    result: 'success'
  };
}

async function startWorker() {
  try {
    console.log(`[${WORKER_ID}] Connecting to RabbitMQ...`);
    connection = await amqp.connect(RABBITMQ_URL);
    channel = await connection.createChannel();
    
    await channel.assertQueue(QUEUE_NAME, {
      durable: true
    });
    channel.prefetch(1);
    
    console.log(`[${WORKER_ID}] Connected to RabbitMQ`);
    console.log(`[${WORKER_ID}] Waiting for tasks from queue: ${QUEUE_NAME}`);
    
    channel.consume(QUEUE_NAME, async (msg) => {
      if (msg !== null) {
        try {
          const task = JSON.parse(msg.content.toString());
          await processTask(task);
          channel.ack(msg);
          
        } catch (error) {
          console.error(`[${WORKER_ID}] Error processing task:`, error);
          channel.nack(msg, false, true);
        }
      }
    }, {
      noAck: false
    });
    
    connection.on('error', (err) => {
      console.error(`[${WORKER_ID}] RabbitMQ connection error:`, err);
      setTimeout(startWorker, 5000);
    });
    
    connection.on('close', () => {
      console.log(`[${WORKER_ID}] RabbitMQ connection closed. Reconnecting...`);
      setTimeout(startWorker, 5000);
    });
    
  } catch (error) {
    console.error(`[${WORKER_ID}] Failed to start worker:`, error.message);
    setTimeout(startWorker, 5000);
  }
}

process.on('SIGTERM', async () => {
  console.log(`[${WORKER_ID}] SIGTERM received, shutting down gracefully...`);
  console.log(`[${WORKER_ID}] Total tasks processed: ${tasksProcessed}`);
  if (channel) await channel.close();
  if (connection) await connection.close();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log(`[${WORKER_ID}] SIGINT received, shutting down gracefully...`);
  console.log(`[${WORKER_ID}] Total tasks processed: ${tasksProcessed}`);
  if (channel) await channel.close();
  if (connection) await connection.close();
  process.exit(0);
});

setInterval(() => {
  if (tasksProcessed > 0) {
    console.log(`[${WORKER_ID}] Stats - Tasks processed: ${tasksProcessed}`);
  }
}, 10000);

startWorker();