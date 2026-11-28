import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { api } from '../lib/api';

// Printable monthly attendance register (A4 landscape) — /print/register?month=YYYY-MM&department=
// Use the browser's "Save as PDF" to get a PDF.
const COLORS = {
  P: '#e4efe1', L: '#fbf5e6', H: '#edf5fc', A: '#fcf0ee', LV: '#e5f4ff', UL: '#f3e5ec',
  WO: '#f5f5f5', WX: '#fcf0ee', HO: '#e5f4ff', NJ: '#ffffff',
};

export default function PrintRegister() {
  const [params] = useSearchParams();
  const month = params.get('month');
  const department = params.get('department') || '';
  const [state, setState] = useState({ loading: true, error: null, reg: null });

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(month || '')) {
      setState({ loading: false, error: 'No month chosen — open this page from Attendance → Print.', reg: null });
      return;
    }
    api.getAttendanceRegister(month, department)
      .then((r) => setState({ loading: false, error: r.data ? null : 'No register data returned', reg: r.data || null }))
      .catch((e) => setState({ loading: false, error: e.message, reg: null }));
  }, [month, department]);

  const reg = state.reg;
  const label = month ? new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : '';

  return (
    <div className="reg-root">
      <style>{CSS}</style>
      <div className="toolbar no-print">
        <span>{state.loading ? 'Loading…' : state.error || `${reg?.rows?.length ?? 0} employees`}</span>
        <button type="button" onClick={() => window.print()} disabled={!reg}><Printer size={14} /> Print / Save as PDF</button>
      </div>
      {reg && (
        <div className="sheet">
          <header>
            <img src="/bsipl-logo.png" alt="Building Solutions" />
            <div className="t">
              <div className="h">Attendance register — {label}{department ? ` · ${department}` : ''}</div>
              <div className="m">{reg.company || 'Building Solutions India Pvt. Ltd.'} · P present · L late · H half-day · A absent · LV leave · WO weekly off · WX unpaid weekly off · HO holiday · NJ not joined</div>
            </div>
          </header>
          <table>
            <thead>
              <tr>
                <th className="l">Employee</th>
                {reg.dates.map((d) => <th key={d}>{Number(d.slice(8))}</th>)}
                <th>P</th><th>L</th><th>H</th><th>A</th><th>LV</th><th>Paid</th><th>OT h</th>
              </tr>
            </thead>
            <tbody>
              {reg.rows.map((r) => (
                <tr key={r.employee.id}>
                  <td className="l"><b>{r.employee.name}</b><br /><span>{r.employee.enroll_number} · {r.employee.department}</span></td>
                  {r.days.map((d) => <td key={d.date} style={{ background: COLORS[d.code] || '#fff' }}>{d.code}</td>)}
                  <td>{r.totals.present}</td><td>{r.totals.late}</td><td>{r.totals.half}</td><td>{r.totals.absent}</td>
                  <td>{r.totals.leave}</td><td><b>{r.totals.paid_days}</b></td><td>{r.totals.ot_hours}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <footer><span>Generated {new Date().toLocaleString('en-IN')}</span><span>Checked by: ____________________</span></footer>
        </div>
      )}
    </div>
  );
}

const CSS = `
.reg-root { background:#f5f5f5; min-height:100vh; padding:20px; font-family: Inter, system-ui, sans-serif; color:#1e1e1e; }
.toolbar { display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; font-size:13px; }
.toolbar button { display:flex; gap:6px; align-items:center; background:#0d99ff; color:#fff; border:0; border-radius:6px; padding:8px 14px; font-size:13px; cursor:pointer; }
.sheet { background:#fff; padding:20px; }
header { display:flex; gap:16px; align-items:center; margin-bottom:12px; }
header img { height:44px; }
.h { font-size:15px; font-weight:600; }
.m { font-size:9px; color:#757575; margin-top:2px; }
table { width:100%; border-collapse:collapse; font-size:8.5px; }
th, td { border:1px solid #e6e6e6; text-align:center; padding:2px 1px; }
th { background:#fafafa; font-weight:600; }
td.l, th.l { text-align:left; padding:2px 6px; white-space:nowrap; }
td.l span { color:#8c8c8c; font-size:7.5px; }
footer { display:flex; justify-content:space-between; font-size:9px; color:#757575; margin-top:14px; }
@media print {
  @page { size: A4 landscape; margin: 8mm; }
  .no-print { display:none !important; }
  .reg-root { background:#fff; padding:0; }
  .sheet { padding:0; }
  tr { break-inside: avoid; }
}
`;
