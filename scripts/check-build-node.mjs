const [major, minor] = process.versions.node.split('.').map(Number);
if (major !== 24 || minor !== 15) {
  console.error(`Packaging requires Node.js 24.15.x; current version is ${process.versions.node}.`);
  console.error('Run nvm install && nvm use in the project directory, then rerun this command.');
  console.error('Node.js 24.16.0 was observed exiting before Electron ZIP extraction completed.');
  process.exitCode = 1;
}
