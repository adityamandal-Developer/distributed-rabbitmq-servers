#!/bin/bash


echo "Distributed Backend System - Quick Start"
echo "=========================================="
echo ""

if ! command -v docker &> /dev/null; then
    echo "Docker is not installed. Please install Docker Desktop first."
    echo "   Visit: https://www.docker.com/products/docker-desktop"
    exit 1
fi

if ! docker compose version &> /dev/null; then
    echo "Docker Compose is not available."
    exit 1
fi

echo "Docker is installed"
echo ""

echo "Cleaning up existing containers..."
docker compose down 2>/dev/null

echo "Building Docker images..."
docker compose build

if [ $? -ne 0 ]; then
    echo "Build failed. Check error messages above."
    exit 1
fi

echo "Starting services..."
docker compose up -d

if [ $? -ne 0 ]; then
    echo "Failed to start services."
    exit 1
fi

echo "Waiting for services to be ready..."
sleep 10

echo ""
echo "Container Status:"
docker compose ps

echo ""
echo "Testing API Gateway health..."
sleep 2

if curl -s http://localhost:3000/health > /dev/null; then
    echo "API Gateway is healthy!"
else
    echo "API Gateway is starting up... (may take a few more seconds)"
fi

echo ""
echo "System is ready!"
echo ""
echo "Quick Commands:"
echo "   View logs:        docker compose logs -f"
echo "   View worker logs: docker compose logs -f worker-a worker-b worker-c"
echo "   RabbitMQ UI:      http://localhost:15672 (admin/admin123)"
echo "   API Health:       curl http://localhost:3000/health"
echo "   Send request:     curl -X POST http://localhost:3000/api/task -H 'Content-Type: application/json' -d '{\"test\":\"data\"}'"
echo ""
echo "Run Load Test:"
echo "   npm install && npm test"
echo ""
echo "Stop System:"
echo "   docker compose down"
echo ""