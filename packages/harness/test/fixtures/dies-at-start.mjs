// Test adapter that exits before answering hello.
process.stderr.write('cannot load model\n');
process.exit(1);
