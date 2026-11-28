import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { api } from '../lib/api';
import { SalarySlip, SLIP_CSS } from '../components/payroll/SalarySlip';

// Printable A4 salary slips (BSIPL design).
//   /print/slip/:id            one slip
//   /print/slips?month=YYYY-MM all slips for a month, one per page
// Earnings only: basic for paid days + overtime + any extra lines. No PF, no tax.

export default function PrintSlips() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const month = params.get('month');
  const employeeId = params.get('employee');
  const [state, setState] = useState({ loading: true, error: null, slips: [], company: null });

  useEffect(() => {
    (async () => {
      try {
        if (id) {
          const { data } = await api.getSalarySlip(id);
          setState({ loading: false, error: null, slips: [{ slip: data, employee: data.employee }], company: data.company_name });
        } else if (employeeId) {
          const [pay, emp, rules] = await Promise.all([api.getEmployeePayroll(employeeId), api.getEmployee(employeeId), api.getAttendanceRules()]);
          const slips = [...(pay.data || [])].sort((a, b) => String(a.payroll_month).localeCompare(String(b.payroll_month)))
            .map((s) => ({ slip: s, employee: emp.data }));
          setState({ loading: false, error: slips.length ? null : 'No slips for this employee', slips, company: rules.data?.company_name });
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
  }, [id, month, employeeId]);

  return (
    <div className="print-root">
      <style>{SLIP_CSS + CSS}</style>
      <div className="toolbar no-print">
        <span>{state.loading ? 'Loading…' : state.error || `${state.slips.length} slip(s) ready`}</span>
        <button type="button" onClick={() => window.print()} disabled={state.loading || !state.slips.length}><Printer size={14} /> Print / Save as PDF</button>
      </div>
      {state.slips.map(({ slip, employee }) => <div key={slip.id} className="page"><SalarySlip slip={slip} employee={employee} company={state.company} /></div>)}
    </div>
  );
}

const CSS = `
.print-root { background:#f5f5f5; min-height:100vh; padding:24px 0; font-family: "Inter Variable", Inter, system-ui, sans-serif; color:#1e1e1e; }
.toolbar { position:sticky; top:0; z-index:5; width:794px; margin:0 auto 16px; display:flex; justify-content:space-between; align-items:center; font-size:13px; }
.toolbar button { display:flex; gap:6px; align-items:center; background:#0d99ff; color:#fff; border:0; border-radius:6px; padding:8px 14px; font-size:13px; cursor:pointer; }
.page { width:794px; margin:0 auto 24px; box-shadow:0 2px 8px rgba(0,0,0,.06); }
@media print {
  @page { size: A4; margin: 0; }
  .no-print { display:none !important; }
  .print-root { background:#fff; padding:0; }
  .page { box-shadow:none; margin:0; page-break-after:always; break-after:page; }
}
`;
