// Bootstrap will own the migration lease after rs0 elects a writable primary (SDD p. 2).
console.error('db:bootstrap is not implemented in Step 01. No database changes were made.');
process.exitCode = 1;
