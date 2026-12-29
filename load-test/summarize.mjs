// Reads results/<variant>/**/runN.json and writes results/SUMMARY.md + results/summary.json (medians).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LT, save } from './lib.mjs';

const R = join(LT, 'results');
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const runsOf = (v, s) => { const d = join(R, v, s); return existsSync(d) ? readdirSync(d).filter((f) => /^run\d+\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(join(d, f)))) : []; };
const cell = (xs, dp = 0) => `**${median(xs).toFixed(dp)}** (${xs.map((x) => x.toFixed(dp)).join(' / ')})`;
const out = { contention: {}, load: {}, expiry: {} };
let md = '# Kết quả đo\n\nMỗi ô: **median** (từng lần chạy). Sinh bởi `node load-test/summarize.mjs` từ các file `run*.json`; cấu hình máy ở [environment.json](environment.json).\n';

md += '\n## 1. Tranh chấp: 500 request đồng thời, 1 phòng, 1 đêm\n\n| Bản | Dòng inventory | Số lần | Thành công | 409 do Redis lock | 409 đã có người đặt | 5xx | Lỗi khác | Phòng/đêm bị trùng (DB) | CONFIRMED trong DB | p95 ms |\n|---|---|---|---|---|---|---|---|---|---|---|\n';
for (const v of ['main', 'fix', 'nolock']) for (const inv of ['existing', 'missing']) {
  const rs = runsOf(v, `contention-${inv}`); if (!rs.length) continue;
  const f = { ok: rs.map((r) => r.r_200_confirmed), lock: rs.map((r) => r.r_409_redis_lock), booked: rs.map((r) => r.r_409_already_booked), e5: rs.map((r) => r.r_5xx),
    other: rs.map((r) => r.r_200_not_confirmed + r.r_409_other + r.r_4xx_other + r.r_network_error), dup: rs.map((r) => r.db.doubleBookedRoomNights),
    conf: rs.map((r) => r.db.reservationsByStatus.CONFIRMED ?? 0), p95: rs.map((r) => r.latencyMs['p(95)']) };
  out.contention[`${v}/${inv}`] = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, { median: median(x), runs: x }]));
  md += `| ${v} | ${inv === 'existing' ? 'đã có' : 'chưa có'} | ${rs.length} | ${Object.values(f).map((x) => cell(x)).join(' | ')} |\n`;
}
md += '\n## 2. Tải: mỗi VU đặt phòng riêng, không nghỉ giữa các request\n\n| Bản | VU | Số lần | Throughput req/s | p50 ms | p95 ms | p99 ms | Tỉ lệ lỗi % | DB khớp số 200 |\n|---|---|---|---|---|---|---|---|---|\n';
for (const st of ['vus_50', 'vus_100', 'vus_200']) for (const v of ['main', 'fix', 'nolock']) {
  const rs = runsOf(v, 'load'); if (!rs.length) continue;
  const g = (k) => rs.map((r) => r.stages[st][k]);
  out.load[`${v}/${st}`] = Object.fromEntries(['throughputRps', 'p50', 'p95', 'p99', 'errorRate'].map((k) => [k, { median: median(g(k)), runs: g(k) }]));
  md += `| ${v} | ${st.slice(4)} | ${rs.length} | ${cell(g('throughputRps'), 1)} | ${cell(g('p50'))} | ${cell(g('p95'))} | ${cell(g('p99'))} | ${cell(g('errorRate').map((x) => x * 100), 3)} | ${rs.every((r) => r.dbMatchesHttp && r.db.doubleBookedRoomNights === 0) ? 'có, 0 trùng' : 'KHÔNG'} |\n`;
}
md += '\n## 3. Hết hạn: 50 đơn không thanh toán × 2 đêm, 20 đơn đối chứng đã thanh toán\n\n| Bản | Số lần | Đơn bị hủy | Dòng inventory trả lại (kỳ vọng 100) | Đơn đã trả tiền còn CONFIRMED (kỳ vọng 20) | Trễ min s | Trễ median s | Trễ p95 s | Trễ max s |\n|---|---|---|---|---|---|---|---|---|\n';
for (const v of ['main', 'fix']) {
  const rs = runsOf(v, 'expiry'); if (!rs.length) continue;
  const d = (k) => rs.map((r) => r.releaseDelaySeconds[k]);
  const f = [rs.map((r) => r.cancelledUnpaid), rs.map((r) => r.releasedInventoryRows), rs.map((r) => r.paidStillConfirmed)];
  out.expiry[v] = { cancelled: f[0], releasedRows: f[1], paidStillConfirmed: f[2], delaySeconds: Object.fromEntries(['min', 'median', 'p95', 'max'].map((k) => [k, { median: median(d(k)), runs: d(k) }])) };
  md += `| ${v} | ${rs.length} | ${f.map((x) => cell(x)).join(' | ')} | ${['min', 'median', 'p95', 'max'].map((k) => cell(d(k), 1)).join(' | ')} |\n`;
}
writeFileSync(join(R, 'SUMMARY.md'), md);
save(join(R, 'summary.json'), out);
console.log(md);
