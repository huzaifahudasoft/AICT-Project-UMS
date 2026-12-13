// Reserve the ordered, checksummed migration runner. Never report an unapplied migration as successful.
console.error('db:migrate is not implemented in Step 01. No database changes were made.');
process.exitCode = 1;
