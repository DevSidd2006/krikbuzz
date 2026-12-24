$env:DATABASE_URL="postgresql://postgres:krikbuzz-local-test@localhost:55432/krikbuzz"
$env:REDIS_URL="redis://localhost:56379"
$env:STORAGE_DRIVER="postgres"
$env:NODE_ENV="development"
$env:AI_PROVIDER="none"
$env:DEMO_SIMULATOR_ENABLED="false"
$env:PORT="4000"
$env:CORS_ORIGIN="http://localhost:5173"
node dist/server.js
