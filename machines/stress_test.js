require('dotenv').config();
const { supabase } = require('./src/config/supabase');

const API_BASE = process.env.API_URL || 'http://localhost:1300';

async function runStressTest() {
  console.log('\n====================================================');
  console.log('🚀 AttendX System Benchmark & Stress Test Suite');
  console.log('====================================================\n');

  // Scenario 1: Batch Punch Upsert Throughput
  console.log('1️⃣  Benchmarking Raw Punch Batch Ingestion (1,000 Simulated Punches)...');
  const startPunches = Date.now();
  const testPunches = [];
  const baseTime = new Date('2026-08-01T09:00:00');

  for (let i = 0; i < 1000; i++) {
    const enroll = (i % 50) + 101; // 50 employees
    const punchDate = new Date(baseTime.getTime() + i * 360000); // spread over time
    const isoStr = punchDate.getFullYear() + '-' +
      String(punchDate.getMonth() + 1).padStart(2, '0') + '-' +
      String(punchDate.getDate()).padStart(2, '0') + ' ' +
      String(punchDate.getHours()).padStart(2, '0') + ':' +
      String(punchDate.getMinutes()).padStart(2, '0') + ':' +
      String(punchDate.getSeconds()).padStart(2, '0');

    testPunches.push({
      enroll_number: enroll,
      punch_time: isoStr,
      device_id: '336281d8-01e2-43fe-8424-83591f41a7ee',
      verify_mode: 0,
      source: 'stress_test'
    });
  }

  const { error: batchErr } = await supabase
    .from('raw_punches')
    .upsert(testPunches, { onConflict: 'enroll_number,punch_time,device_id', ignoreDuplicates: true });

  const durationPunches = Date.now() - startPunches;
  if (batchErr) {
    console.log(`❌ Batch punch insert failed: ${batchErr.message}`);
  } else {
    console.log(`✅ 1,000 Punches Ingested in ${durationPunches} ms (${(1000 / (durationPunches / 1000)).toFixed(0)} punches/sec)\n`);
  }

  // Scenario 2: Concurrent API Endpoints Load
  console.log('2️⃣  Benchmarking Concurrent API Requests (50 Parallel Requests)...');
  const startApi = Date.now();
  const apiRequests = [];

  for (let i = 0; i < 50; i++) {
    const endpoint = (i % 2 === 0) 
      ? `${API_BASE}/api/attendance/daily?work_date=2026-08-29`
      : `${API_BASE}/api/employees`;
    apiRequests.push(fetch(endpoint).then(r => r.json()).catch(e => ({ error: e.message })));
  }

  const results = await Promise.all(apiRequests);
  const durationApi = Date.now() - startApi;
  const successCount = results.filter(r => r.success).length;

  console.log(`✅ 50 Concurrent API Requests completed in ${durationApi} ms`);
  console.log(`   Success Rate: ${successCount}/50 | Average Latency: ${(durationApi / 50).toFixed(1)} ms/req\n`);

  // Scenario 3: Monthly Payroll Computation Performance
  console.log('3️⃣  Benchmarking Payroll Computation Engine...');
  const startPayroll = Date.now();
  try {
    const res = await fetch(`${API_BASE}/api/payroll/compute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month: '2026-08-01' })
    }).then(r => r.json());
    const durationPayroll = Date.now() - startPayroll;
    console.log(`✅ Payroll Computation for 2026-08 completed in ${durationPayroll} ms`);
    console.log(`   Employees Calculated: ${res.count || 0} | Status: OK\n`);
  } catch (err) {
    console.log(`⚠️  Payroll computation stress call: ${err.message}\n`);
  }

  // Cleanup test punches
  console.log('🧹 Cleaning up stress test data...');
  await supabase.from('raw_punches').delete().eq('source', 'stress_test');
  console.log('✅ Cleanup complete.\n');

  console.log('====================================================');
  console.log('🎉 Stress Test Suite Complete!');
  console.log('====================================================\n');
}

runStressTest().catch(console.error);
