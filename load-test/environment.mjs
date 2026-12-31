// Records host, containers and effective app settings into results/environment.json.
// Run while the load-test stack is up.
import { execSync } from 'node:child_process';
import os from 'node:os';
import { join } from 'node:path';
import { API, LT, save, sql } from './lib.mjs';
const sh = (c) => execSync(c, { encoding: 'utf8', cwd: LT }).trim();
const metric = async (n) => { const r = await fetch(`${API}/actuator/metrics/${n}`); return r.ok ? (await r.json()).measurements[0].value : null; };
const env = {
  recordedAt: new Date().toISOString(),
  host: { cpu: os.cpus()[0].model.trim(), logicalCpus: os.cpus().length, ramGiB: +(os.totalmem() / 2 ** 30).toFixed(1), os: `${os.version()} ${os.release()}` },
  docker: { ...JSON.parse(sh('docker version --format "{{json .Server}}"').replace(/^(.*)$/s, '{"s":$1}')).s, Components: undefined, info: sh('docker info --format "cpus={{.NCPU}} memBytes={{.MemTotal}}"') },
  containers: sh('docker ps --format "{{.Names}} | {{.Image}}"').split('\n'),
  images: sh('docker images hre-loadtest --format "{{.Tag}} {{.ID}}"').split('\n'),
  commits: Object.fromEntries(['main', 'fix/booking-transaction', 'experiment/no-redis-lock'].map((b) => [b, sh(`git rev-parse ${b}`)])),
  app: { instances: 1, java: sh('docker exec hre-loadtest-app-1 java -version 2>&1').split('\n')[0], resourceLimits: 'none',
    hikariMaxPool: await metric('hikaricp.connections.max'), hikariMinIdle: await metric('hikaricp.connections.min'),
    jvmMaxHeapMiB: await metric('jvm.memory.max?tag=area:heap').then((v) => v && Math.round(v / 2 ** 20)), tomcatMaxThreads: 'Spring Boot default (200)' },
  postgres: { version: sql('show server_version'), maxConnections: sql('show max_connections'), sharedBuffers: sql('show shared_buffers') },
  dataset: JSON.parse(sql("SELECT json_build_object('users', (SELECT count(*) FROM users), 'rooms', (SELECT count(*) FROM rooms), 'hotels', (SELECT count(*) FROM hotels))")),
  notes: ['reservations, payments and room_inventory are truncated before every run', 'k6 runs in Docker on the same machine and shares CPU with the app', 'payment gateway is an in-process mock with no added latency'],
};
save(join(LT, 'results/environment.json'), env);
console.log(JSON.stringify(env, null, 2));
