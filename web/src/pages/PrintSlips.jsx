import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency } from '../lib/format';

// Printable A4 salary slips (BSIPL design).
//   /print/slip/:id            one slip
//   /print/slips?month=YYYY-MM all slips for a month, one per page
// Earnings only: basic for paid days + overtime + any extra lines. No PF, no tax.

const n = (v) => Number(v) || 0;
const money = (v) => formatCurrency(v).replace('₹', '₹');

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function words(num) {
  const two = (x) => (x < 20 ? ONES[x] : `${TENS[Math.floor(x / 10)]}${x % 10 ? `-${ONES[x % 10]}` : ''}`);
  const three = (x) => (x >= 100 ? `${ONES[Math.floor(x / 100)]} hundred${x % 100 ? ` ${two(x % 100)}` : ''}` : two(x));
  let r = Math.round(num);
  if (!r) return 'Zero rupees only';
  const parts = [];
  for (const [size, name] of [[10000000, 'crore'], [100000, 'lakh'], [1000, 'thousand']]) {
    if (r >= size) { parts.push(`${three(Math.floor(r / size))} ${name}`); r %= size; }
  }
  if (r) parts.push(three(r));
  const s = parts.join(' ');
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} rupees only`;
}

function Slip({ slip, employee, company }) {
  const month = new Date(`${String(slip.payroll_month).slice(0, 7)}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const days = n(slip.total_days) || 30;
  const perDay = n(slip.one_day_salary);
  const monthly = Math.round(perDay * days);
  const paidDays = perDay ? Math.round((n(slip.base_salary_earned) / perDay) * 100) / 100 : 0;
  const otRate = n(slip.overtime_hours) ? n(slip.overtime_amount) / n(slip.overtime_hours) : 0;
  const extra = Array.isArray(slip.extra_lines) ? slip.extra_lines : [];
  const attendance = [
    ['Days in month', days], ['Present', n(slip.days_attended) - n(slip.days_half)], ['Half-days', n(slip.days_half)],
    ['Absent', n(slip.days_absent)], ['Paid days', paidDays],
  ];

  return (
    <section className="slip">
      <header className="slip-head">
        <div>
          <img src="/bsipl-logo.png" alt="Building Solutions" className="slip-logo" />
          <div className="muted">{company || 'Building Solutions India Pvt. Ltd.'}</div>
        </div>
        <div className="right">
          <div className="overline">Salary slip</div>
          <div className="month">{month}</div>
          {slip.locked ? <div className="muted">Finalised</div> : <div className="draft">DRAFT — not final</div>}
        </div>
      </header>
      <div className="bar" />

      <div className="info">
        <div>
          <Row k="Employee" v={employee?.name || '—'} />
          <Row k="Employee ID" v={employee?.enroll_number ?? '—'} />
          <Row k="Department" v={employee?.department || '—'} />
        </div>
        <div>
          <Row k="Designation" v={employee?.designation || '—'} />
          <Row k="Pay period" v={month} />
          <Row k="Monthly salary" v={money(monthly)} />
        </div>
      </div>

      <div className="overline mt">Attendance</div>
      <div className="strip">
        {attendance.map(([k, v], i) => (
          <div key={k} className={i === attendance.length - 1 ? 'cell hl' : 'cell'}>
            <div className="big">{v}</div><div className="muted">{k}</div>
          </div>
        ))}
      </div>

      <div className="overline mt">Earnings</div>
      <table className="earn">
        <thead><tr><th>Description</th><th>Calculation</th><th className="num">Amount</th></tr></thead>
        <tbody>
          <tr><td>Basic salary</td><td className="muted">{money(monthly)} ÷ {days} × {paidDays} paid days</td><td className="num">{money(slip.base_salary_earned)}</td></tr>
          {n(slip.overtime_amount) > 0 && (
            <tr><td>Overtime</td><td className="muted">{n(slip.overtime_hours)} h × {money(otRate)} per hour</td><td className="num">{money(slip.overtime_amount)}</td></tr>
          )}
          {extra.map((l, i) => (
            <tr key={i}><td>{l.label}</td><td className="muted">{n(l.amount) < 0 ? 'Adjustment' : 'Added'}</td><td className="num">{money(l.amount)}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td>Total earnings</td><td /><td className="num">{money(slip.total_earnings)}</td></tr></tfoot>
      </table>

      <div className="net">
        <div><div className="overline">Net pay</div><div className="muted">{words(slip.net_pay)}</div></div>
        <div className="amount">{money(slip.net_pay)}</div>
      </div>

      <footer className="slip-foot"><span>Computer-generated salary slip · no signature required</span><span>BSIPL · Accounts</span></footer>
    </section>
  );
}

const Row = ({ k, v }) => <div className="row"><span className="muted">{k}</span><span className="strong">{v}</span></div>;

export default function PrintSlips() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const month = params.get('month');
  const [state, setState] = useState({ loading: true, error: null, slips: [], company: null });

  useEffect(() => {
    (async () => {
      try {
        if (id) {
          const { data } = await api.getSalarySlip(id);
          setState({ loading: false, error: null, slips: [{ slip: data, employee: data.employee }], company: data.company_name });
        } else if (month) {
          const [pay, emps, rules] = await Promise.all([api.getPayroll(month), api.getEmployees(), api.getAttendanceRules()]);
          const byId = Object.fromEntries((emps.data || []).map((e) => [e.id, e]));
          const slips = (pay.data || []).map((s) => ({ slip: s, employee: byId[s.employee_id] }))
            .sort((a, b) => String(a.employee?.name).localeCompare(String(b.employee?.name)));
          setState({ loading: false, error: null, slips, company: rules.data?.company_name });
        } else {
          setState({ loading: false, error: 'Nothing to print', slips: [], company: null });
        }
      } catch (e) {
        setState({ loading: false, error: e.message, slips: [], company: null });
      }
    })();
  }, [id, month]);

  return (
    <div className="print-root">
      <style>{CSS}</style>
      <div className="toolbar no-print">
        <span>{state.loading ? 'Loading…' : state.error || `${state.slips.length} slip(s) ready`}</span>
        <button type="button" onClick={() => window.print()} disabled={state.loading || !state.slips.length}><Printer size={14} /> Print / Save as PDF</button>
      </div>
      {state.slips.map(({ slip, employee }) => <Slip key={slip.id} slip={slip} employee={employee} company={state.company} />)}
    </div>
  );
}

const CSS = `
.print-root { background:#f5f5f5; min-height:100vh; padding:24px 0; font-family: Inter, system-ui, sans-serif; color:#1e1e1e; }
.toolbar { position:sticky; top:0; z-index:5; width:794px; margin:0 auto 16px; display:flex; justify-content:space-between; align-items:center; font-size:13px; }
.toolbar button { display:flex; gap:6px; align-items:center; background:#0d99ff; color:#fff; border:0; border-radius:6px; padding:8px 14px; font-size:13px; cursor:pointer; }
.slip { width:794px; min-height:1123px; margin:0 auto 24px; background:#fff; padding:56px; box-sizing:border-box; display:flex; flex-direction:column; gap:18px; box-shadow:0 2px 8px rgba(0,0,0,.06); }
.slip-head { display:flex; justify-content:space-between; align-items:flex-start; }
.slip-logo { height:72px; display:block; margin-bottom:6px; }
.right { text-align:right; }
.overline { font-size:10px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:#0a6fc2; }
.month { font-size:20px; font-weight:600; margin-top:2px; }
.draft { font-size:11px; font-weight:600; color:#946510; margin-top:4px; }
.muted { color:#757575; font-size:11px; }
.strong { font-weight:600; font-size:12px; }
.bar { height:3px; background:#0d99ff; border-radius:2px; }
.info { display:grid; grid-template-columns:1fr 1fr; gap:32px; }
.row { display:flex; justify-content:space-between; padding:3px 0; font-size:12px; }
.mt { margin-top:4px; }
.strip { display:grid; grid-template-columns:repeat(5,1fr); border:1px solid #e6e6e6; border-radius:6px; overflow:hidden; }
.cell { text-align:center; padding:8px 4px; border-right:1px solid #e6e6e6; }
.cell:last-child { border-right:0; }
.cell.hl { background:#e5f4ff; }
.cell .big { font-size:16px; font-weight:600; }
.earn { width:100%; border-collapse:collapse; border:1px solid #e6e6e6; font-size:12px; }
.earn th { background:#fafafa; text-align:left; font-size:10px; color:#757575; font-weight:600; padding:8px 12px; border-bottom:1px solid #e6e6e6; }
.earn td { padding:8px 12px; border-bottom:1px solid #e6e6e6; }
.earn tfoot td { font-weight:600; background:#fafafa; border-bottom:0; }
.num { text-align:right; white-space:nowrap; }
.net { display:flex; justify-content:space-between; align-items:center; background:#e5f4ff; border-radius:8px; padding:16px 20px; }
.net .amount { font-size:30px; font-weight:600; }
.slip-foot { margin-top:auto; display:flex; justify-content:space-between; font-size:10px; color:#8c8c8c; border-top:1px solid #e6e6e6; padding-top:12px; }
@media print {
  @page { size: A4; margin: 0; }
  .no-print { display:none !important; }
  .print-root { background:#fff; padding:0; }
  .slip { box-shadow:none; margin:0; page-break-after:always; break-after:page; }
}
`;
