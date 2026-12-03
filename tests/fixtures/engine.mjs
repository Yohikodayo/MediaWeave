/**
 * @file 模擬探測、轉檔、錯誤與取消行為，供子程序生命週期測試使用。
 */
// Controlled subprocess fixture; this does not stand in for real FFmpeg acceptance tests.
import { writeFileSync } from 'node:fs';
const mode = process.argv[2];
const args = process.argv.slice(3);
if (mode === 'probe') {
  console.log(JSON.stringify({ format: { format_name: 'mov,mp4', duration: '10' }, streams: [
    { index: 0, codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080 },
    { index: 1, codec_type: 'audio', codec_name: 'aac', channels: 2 }
  ] }));
} else if (mode === 'invalid-probe') { console.log('{"format":{},"streams":[]}'); }
else if (mode === 'fail') { console.error('conversion failed'); process.exitCode = 1; }
else if (mode === 'timeout') { setInterval(() => {}, 1000); }
else if (mode === 'large') { console.log('x'.repeat(10000)); }
else if (mode === 'cancel') {
  process.on('SIGTERM', () => { setTimeout(() => process.exit(0), 50); });
  console.log('out_time_us=1000000'); setInterval(() => console.error('working'), 100);
} else if (mode === 'stubborn') {
  process.on('SIGTERM', () => {}); console.log('out_time_us=1000000'); setInterval(() => {}, 100);
} else { writeFileSync(args.at(-1), 'fixture-output'); console.log('out_time_us=10000000\nprogress=end'); }
