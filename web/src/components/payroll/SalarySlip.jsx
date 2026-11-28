import { formatCurrency } from '../../lib/format';

// The A4 salary slip (BSIPL design). Used by the Payroll reading pane and the print pages,
// so what you see on screen is exactly what prints.
// Earnings only: basic for paid days + overtime + any extra lines. No PF, no tax.

const n = (v) => Number(v) || 0;
const money = (v) => formatCurrency(v);

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export function amountInWords(num) {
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

const Row = ({ k, v }) => <div className="row"><span className="muted">{k}</span><span className="strong">{v}</span></div>;

export function SalarySlip({ slip, employee, company }) {
  const month = new Date(`${String(slip.payroll_month).slice(0, 7)}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const days = n(slip.total_days) || 30;
  const perDay = n(slip.one_day_salary);
  // Computed slips retain their original basis in the calculation note, including older months.
  const basis = !slip.is_edited && String(slip.notes || '').match(/^Base ₹([\d,.]+) ÷ (\d+) days × ([\d.]+) paid days/);
  const monthly = basis ? Number(basis[1].replaceAll(',', '')) : null;
  const paidDays = basis ? Number(basis[3]) : perDay ? Math.round((n(slip.base_salary_earned) / perDay) * 100) / 100 : 0;
  const otRate = n(slip.overtime_hours) ? n(slip.overtime_amount) / n(slip.overtime_hours) : 0;
  const extra = Array.isArray(slip.extra_lines) ? slip.extra_lines : [];
  const attendance = [
    ['Days in month', days], ['Present', n(slip.days_attended) - n(slip.days_half)], ['Half-days', n(slip.days_half)],
    ['Absent', n(slip.days_absent)], ['Paid days', paidDays],
  ];
  const finalised = slip.locked || slip.status === 'finalized';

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
          {finalised ? <div className="muted">Finalised</div> : <div className="draft">DRAFT — not final</div>}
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
          {basis ? <Row k="Monthly salary" v={money(monthly)} /> : <Row k="Day rate" v={money(perDay)} />}
        </div>
      </div>

      <div className="overline mt">Attendance</div>
      <div className="strip">
        {attendance.map(([k, v], i) => (
          <div key={k} className={i === attendance.length - 1 ? 'cell hl' : 'cell'}>
            <div className={`big${k === 'Absent' && v > 0 ? ' red' : ''}`}>{v}</div><div className="muted">{k}</div>
          </div>
        ))}
      </div>

      <div className="overline mt">Earnings</div>
      <table className="earn">
        <thead><tr><th>Description</th><th>Calculation</th><th className="num">Amount</th></tr></thead>
        <tbody>
          <tr><td>Basic salary</td><td className="muted">{basis ? `${money(monthly)} ÷ ${basis[2]} × ${paidDays} paid days` : `${money(perDay)} per paid day`}</td><td className="num">{money(slip.base_salary_earned)}</td></tr>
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
        <div><div className="overline">Net pay</div><div className="muted">{amountInWords(slip.net_pay)}</div></div>
        <div className="amount">{money(slip.net_pay)}</div>
      </div>

      <footer className="slip-foot"><span>Computer-generated salary slip · no signature required</span><span>BSIPL · Accounts</span></footer>
    </section>
  );
}

/** Styles for <SalarySlip>, scoped under .slip so they never leak into the app. */
export const SLIP_CSS = `
.slip { width:794px; min-height:1123px; background:#fff; padding:56px; box-sizing:border-box; display:flex; flex-direction:column; gap:18px; font-family: "Inter Variable", Inter, system-ui, sans-serif; color:#1e1e1e; text-align:left; }
.slip .slip-head { display:flex; justify-content:space-between; align-items:flex-start; }
.slip .slip-logo { height:72px; display:block; margin-bottom:6px; }
.slip .right { text-align:right; }
.slip .overline { font-size:10px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:#0a6fc2; }
.slip .month { font-size:20px; font-weight:600; margin-top:2px; }
.slip .draft { font-size:11px; font-weight:600; color:#946510; margin-top:4px; }
.slip .muted { color:#757575; font-size:11px; }
.slip .strong { font-weight:600; font-size:12px; }
.slip .bar { height:3px; background:#0d99ff; border-radius:2px; }
.slip .info { display:grid; grid-template-columns:1fr 1fr; gap:32px; }
.slip .row { display:flex; justify-content:space-between; padding:3px 0; font-size:12px; }
.slip .mt { margin-top:4px; }
.slip .strip { display:grid; grid-template-columns:repeat(5,1fr); border:1px solid #e6e6e6; border-radius:6px; overflow:hidden; }
.slip .cell { text-align:center; padding:8px 4px; border-right:1px solid #e6e6e6; }
.slip .cell:last-child { border-right:0; }
.slip .cell.hl { background:#e5f4ff; }
.slip .cell .big { font-size:16px; font-weight:600; }
.slip .cell .big.red { color:#c4412b; }
.slip .earn { width:100%; border-collapse:collapse; border:1px solid #e6e6e6; font-size:12px; }
.slip .earn th { background:#fafafa; text-align:left; font-size:10px; color:#757575; font-weight:600; padding:8px 12px; border-bottom:1px solid #e6e6e6; }
.slip .earn td { padding:8px 12px; border-bottom:1px solid #e6e6e6; }
.slip .earn tfoot td { font-weight:600; background:#fafafa; border-bottom:0; }
.slip .num { text-align:right; white-space:nowrap; }
.slip .net { display:flex; justify-content:space-between; align-items:center; background:#e5f4ff; border-radius:8px; padding:16px 20px; }
.slip .net .amount { font-size:30px; font-weight:600; }
.slip .slip-foot { margin-top:auto; display:flex; justify-content:space-between; font-size:10px; color:#8c8c8c; border-top:1px solid #e6e6e6; padding-top:12px; }
`;
