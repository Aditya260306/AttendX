// Monthly attendance register → Excel (.xlsx), built from /api/reports/attendance-register
// so the codes and paid days match payroll exactly.
// Sheets: 1) Register (code per day + totals)  2) In-out times  3) Department summary
import { api } from './api';

const FILL = {
  P: 'FFE4EFE1', L: 'FFFBF5E6', H: 'FFEDF5FC', A: 'FFFCF0EE', LV: 'FFE5F4FF', UL: 'FFF3E5EC',
  WO: 'FFF5F5F5', WX: 'FFFCF0EE', HO: 'FFE5F4FF', NJ: 'FFFFFFFF',
};
const LEGEND = 'P present · L late · H half-day · A absent · LV company leave · UL unpaid leave · WO weekly off · WX weekly off unpaid · HO holiday · NJ not joined';

export async function exportRegisterExcel(month, department) {
  const [{ default: ExcelJS }, { saveAs }, res] = await Promise.all([
    import('exceljs'), import('file-saver'), api.getAttendanceRegister(month, department),
  ]);
  const reg = res.data;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AttendX';
  const title = `${reg.company || 'Building Solutions India Pvt. Ltd.'} — Attendance register ${month}${department ? ` · ${department}` : ''}`;
  const dayHeaders = reg.dates.map((d) => Number(d.slice(8)));
  const totalCols = [['Present', 'present'], ['Late', 'late'], ['Half', 'half'], ['Absent', 'absent'], ['Leave', 'leave'],
    ['WO', 'weekly_off'], ['Holiday', 'holiday'], ['Paid days', 'paid_days'], ['Hours', 'hours'], ['OT h', 'ot_hours']];

  // 1. Register
  const ws = wb.addWorksheet('Register', { views: [{ state: 'frozen', xSplit: 3, ySplit: 3 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, paperSize: 9 } });
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow([LEGEND]).font = { size: 9, color: { argb: 'FF757575' } };
  const head = ws.addRow(['ID', 'Employee', 'Department', ...dayHeaders, ...totalCols.map((c) => c[0])]);
  head.font = { bold: true, size: 9 };
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } }; c.alignment = { horizontal: 'center' }; });
  for (const r of reg.rows) {
    const row = ws.addRow([r.employee.enroll_number, r.employee.name, r.employee.department,
      ...r.days.map((d) => d.code), ...totalCols.map(([, k]) => r.totals[k])]);
    row.font = { size: 9 };
    r.days.forEach((d, i) => {
      const cell = row.getCell(4 + i);
      cell.alignment = { horizontal: 'center' };
      if (FILL[d.code]) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[d.code] } };
    });
  }
  ws.getColumn(1).width = 7; ws.getColumn(2).width = 24; ws.getColumn(3).width = 16;
  for (let i = 0; i < dayHeaders.length; i++) ws.getColumn(4 + i).width = 4.2;
  for (let i = 0; i < totalCols.length; i++) ws.getColumn(4 + dayHeaders.length + i).width = 8;

  // 2. In-out times
  const times = wb.addWorksheet('In-out times', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
  times.addRow(['ID', 'Employee', ...reg.dates.map((d) => d.slice(5))]).font = { bold: true, size: 9 };
  for (const r of reg.rows) {
    times.addRow([r.employee.enroll_number, r.employee.name,
      ...r.days.map((d) => (d.in ? `${d.in}–${d.out || '…'}` : d.code))]).font = { size: 9 };
  }
  times.getColumn(2).width = 24;
  for (let i = 0; i < reg.dates.length; i++) times.getColumn(3 + i).width = 11;

  // 3. Department summary
  const dep = wb.addWorksheet('Department summary');
  dep.addRow(['Department', 'Employees', 'Present days', 'Absent days', 'Late days', 'Leave days', 'Paid days', 'OT hours']).font = { bold: true };
  const byDept = {};
  for (const r of reg.rows) {
    const d = (byDept[r.employee.department] ||= { n: 0, present: 0, absent: 0, late: 0, leave: 0, paid: 0, ot: 0 });
    d.n++; d.present += r.totals.present + r.totals.half * 0.5; d.absent += r.totals.absent; d.late += r.totals.late;
    d.leave += r.totals.leave; d.paid += r.totals.paid_days; d.ot += r.totals.ot_hours;
  }
  for (const [name, d] of Object.entries(byDept).sort()) {
    dep.addRow([name, d.n, d.present, d.absent, d.late, d.leave, Math.round(d.paid * 100) / 100, Math.round(d.ot * 100) / 100]);
  }
  dep.columns.forEach((c) => { c.width = 16; });

  const buf = await wb.xlsx.writeBuffer();
  saveAs(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `attendance-register-${month}${department ? `-${department}` : ''}.xlsx`);
}
