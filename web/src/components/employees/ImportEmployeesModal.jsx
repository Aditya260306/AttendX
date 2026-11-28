import { useRef, useState } from 'react';
import { Upload, CheckCircle2, XCircle } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { parseCSV } from '../../lib/csv';
import { api } from '../../lib/api';

const REQUIRED = ['enroll_number', 'name', 'base_salary'];
const TEMPLATE = 'enroll_number,name,email,phone,department,designation,employment_type,base_salary\n1010,Jane Cooper,jane@company.com,9876500010,IT,Developer,full-time,55000';

export function ImportEmployeesModal({ open, onClose, onImported }) {
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [results, setResults] = useState(null);
  const fileRef = useRef(null);

  const reset = () => {
    setRows([]);
    setFileName('');
    setResults(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleFile = (file) => {
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (e) => {
      const { rows } = parseCSV(e.target.result);
      setRows(rows);
    };
    reader.readAsText(file);
  };

  const missingRequired = rows.length > 0 && !REQUIRED.every((r) => Object.keys(rows[0]).includes(r));

  const handleImport = async () => {
    setImporting(true);
    const outcomes = [];
    for (const row of rows) {
      try {
        await api.createEmployee({
          enroll_number: Number(row.enroll_number),
          name: row.name,
          email: row.email || undefined,
          phone: row.phone || undefined,
          department: row.department || undefined,
          designation: row.designation || undefined,
          employment_type: row.employment_type || 'full-time',
          base_salary: Number(row.base_salary),
        });
        outcomes.push({ row, ok: true });
      } catch (e) {
        outcomes.push({ row, ok: false, error: e.message });
      }
    }
    setResults(outcomes);
    setImporting(false);
    onImported?.();
  };

  return (
    <Modal open={open} onClose={handleClose} title="Import employees" subtitle="Upload a CSV to add multiple employees at once" width={480}>
      <div className="flex flex-col gap-4">
        {!results ? (
          <>
            <button
              onClick={() => fileRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 h-32 rounded-control border-2 border-dashed border-[var(--color-hairline-strong)] hover:border-sage hover:bg-sage-soft transition-colors"
            >
              <Upload size={20} strokeWidth={1.5} className="text-ink-muted" />
              <span className="text-[13px] text-ink-secondary">
                {fileName || 'Click to choose a CSV file'}
              </span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />

            <details className="text-[12px] text-ink-muted">
              <summary className="cursor-pointer select-none hover:text-ink">Expected format</summary>
              <pre className="mt-2 p-3 rounded-control bg-[var(--color-paper)] overflow-x-auto text-[11px] leading-relaxed">{TEMPLATE}</pre>
            </details>

            {rows.length > 0 && (
              <div className="rounded-control border border-[var(--color-hairline)] overflow-hidden">
                <div className="px-3.5 py-2 bg-[var(--color-paper)] text-[12px] font-medium text-ink-secondary">
                  {rows.length} row{rows.length !== 1 ? 's' : ''} found
                </div>
                <div className="max-h-40 overflow-y-auto">
                  {rows.slice(0, 8).map((r, i) => (
                    <div key={i} className="px-3.5 py-1.5 text-[12.5px] text-ink flex items-center justify-between border-t border-[var(--color-hairline)]">
                      <span className="truncate">{r.name || '—'}</span>
                      <span className="text-ink-muted">{r.enroll_number}</span>
                    </div>
                  ))}
                  {rows.length > 8 && (
                    <div className="px-3.5 py-1.5 text-[11.5px] text-ink-muted border-t border-[var(--color-hairline)]">
                      +{rows.length - 8} more
                    </div>
                  )}
                </div>
              </div>
            )}

            {missingRequired && (
              <div className="text-[12.5px] text-mauve">
                CSV must include columns: {REQUIRED.join(', ')}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={handleClose} disabled={importing}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleImport}
                disabled={!rows.length || missingRequired || importing}
              >
                {importing ? 'Importing…' : `Import ${rows.length || ''} employee${rows.length === 1 ? '' : 's'}`}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
              {results.map((r, i) => (
                <div key={i} className="flex items-center gap-2 text-[13px]">
                  {r.ok ? (
                    <CheckCircle2 size={14} className="text-sage shrink-0" strokeWidth={2} />
                  ) : (
                    <XCircle size={14} className="text-mauve shrink-0" strokeWidth={2} />
                  )}
                  <span className="text-ink truncate">{r.row.name}</span>
                  {!r.ok && <span className="text-mauve text-[11.5px] truncate">— {r.error}</span>}
                </div>
              ))}
            </div>
            <div className="text-[12.5px] text-ink-muted">
              {results.filter((r) => r.ok).length} of {results.length} imported successfully
            </div>
            <div className="flex items-center justify-end pt-1">
              <Button variant="primary" onClick={handleClose}>Done</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
