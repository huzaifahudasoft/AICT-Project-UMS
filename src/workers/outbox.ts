// This will be a separate process, not a task started by an HTTP request (SDD p. 7).
console.error('worker:start is not implemented in Step 01. No outbox jobs were claimed.');
process.exitCode = 1;
