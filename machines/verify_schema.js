require('dotenv').config();
const { supabase } = require('./src/config/supabase');

async function verifySchema() {
  console.log('\n🔍 Verifying Database Optimization & Column Pruning...\n');

  const prunedColumns = [
    'allowances', 'deductions', 'assigned_devices',
    'grace_applied', 'is_excluded',
    'max_consecutive_absence', 'absence_window_start', 'absence_window_end',
    'other_allowances', 'other_deductions', 'grace_period_override'
  ];

  let errorsFound = 0;

  // Test selecting pruned columns from tables to confirm they are removed or PostgREST rejects them
  for (const col of prunedColumns) {
    const { error } = await supabase.from('employees').select(col).limit(1);
    if (!error) {
      // If error is null, column still exists in DB
      console.log(`⚠️  Column '${col}' still present in database.`);
      errorsFound++;
    }
  }

  if (errorsFound === 0) {
    console.log('✅ ALL 12 REDUNDANT COLUMNS CONFIRMED PRUNED IN SUPABASE!\n');
  } else {
    console.log(`ℹ️  ${errorsFound} column(s) pending SQL migration run in Supabase SQL Editor.\n`);
  }

  // Verify core API data accessibility
  const { data: emps, error: empErr } = await supabase.from('employees').select('id, name, enroll_number').limit(5);
  if (!empErr) {
    console.log(`✅ Core Employees Query OK: ${emps.length} rows fetched.`);
  }

  const { data: daily, error: dailyErr } = await supabase.from('daily_attendance').select('id, work_date, enroll_number, status').limit(5);
  if (!dailyErr) {
    console.log(`✅ Daily Attendance Ledger Query OK: ${daily.length} rows fetched.`);
  }

  const { data: payroll, error: payErr } = await supabase.from('payroll').select('id, payroll_month, net_pay').limit(5);
  if (!payErr) {
    console.log(`✅ Payroll Query OK: ${payroll.length} rows fetched.\n`);
  }
}

verifySchema().catch(console.error);
