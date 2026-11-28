import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Upload,
  FileText,
  AlertTriangle,
  CheckCircle,
  Search,
  ChevronRight,
  ChevronLeft,
  Database,
  Calendar,
  Users,
  ArrowRight,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { api } from '../../lib/api';

// ─── Steps ────────────────────────────────────────────────────────────────────
const STEP_UPLOAD   = 0;
const STEP_PREVIEW  = 1;
const STEP_DEVICE   = 2;
const STEP_DONE     = 3;

export default function BackupUploadModal({ isOpen, onClose, devices = [], onSuccess }) {
  const [step, setStep]             = useState(STEP_UPLOAD);
  const [file, setFile]             = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState(null);
  const [encryptedErr, setEncryptedErr] = useState(false);
  const [result, setResult]         = useState(null);
  const [search, setSearch]         = useState('');
  const [page, setPage]             = useState(1);
  const PAGE_SIZE = 12;

  // Reset when modal opens/closes
  useEffect(() => {
    if (!isOpen) return;
    setStep(STEP_UPLOAD);
    setFile(null);
    setPreviewData(null);
    setSelectedDeviceId('');
    setLoading(false);
    setError(null);
    setEncryptedErr(false);
    setResult(null);
    setSearch('');
    setPage(1);
  }, [isOpen]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // ─── File selection + preview call ──────────────────────────────────────────
  const handleFileChange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;

    setFile(f);
    setError(null);
    setEncryptedErr(false);
    setPreviewData(null);
    setLoading(true);

    try {
      const fd = new FormData();
      fd.append('file', f);

      let res;
      try {
        res = await api.previewBackupFile(fd);
      } catch (apiErr) {
        res = apiErr?.data || { success: false, error: apiErr.message };
      }

      if (res.warning === 'ENCRYPTED_BACKUP') {
        setEncryptedErr(true);
      } else if (!res.success) {
        setError(res.error || 'Could not parse this file.');
      } else {
        setPreviewData(res);
        setStep(STEP_PREVIEW);
        setSearch('');
        setPage(1);
      }
    } catch (err) {
      setError(err.message || 'Upload failed');
    } finally {
      setLoading(false);
    }
  };

  // ─── Import ─────────────────────────────────────────────────────────────────
  const handleImport = async () => {
    if (!file) return;
    setLoading(true);
    setError(null);

    try {
      const fd = new FormData();
      fd.append('file', file);
      if (selectedDeviceId) fd.append('device_id', selectedDeviceId);

      let res;
      try {
        res = await api.uploadBackupFile(fd);
      } catch (apiErr) {
        res = apiErr?.data || { success: false, error: apiErr.message };
      }

      if (!res.success) {
        setError(res.error || 'Import failed');
        return;
      }

      // Trigger attendance recompute for all affected dates
      if (previewData?.dateRange?.start && previewData?.dateRange?.end) {
        try {
          // Recalculate attendance from the imported punches (no device involved).
          await api.recomputeAttendance({
            startDate: previewData.dateRange.start,
            endDate: previewData.dateRange.end,
          });
        } catch (_) { /* non-fatal */ }
      }

      setResult(res);
      setStep(STEP_DONE);
      onSuccess?.();
    } catch (err) {
      setError(err.message || 'Import failed');
    } finally {
      setLoading(false);
    }
  };

  // ─── Filtered records for preview table ─────────────────────────────────────
  const allRecords   = previewData?.records || [];
  const filtered     = allRecords.filter((r) => {
    const q = search.toLowerCase();
    return !q || String(r.enroll_number).includes(q) || r.punch_time.includes(q);
  });
  const totalPages   = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRecords  = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  if (!isOpen) return null;

  // ─── Modal shell ────────────────────────────────────────────────────────────
  return createPortal(
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center p-4">
        {/* Backdrop */}
        <div
          onClick={onClose}
          className="absolute inset-0 bg-[rgba(23,22,15,0.35)] backdrop-blur-sm" />

        {/* Dialog */}
        <div
          className="relative flex flex-col w-full max-w-3xl max-h-[90vh] rounded-card border border-[var(--color-hairline-strong)] bg-[var(--color-surface-solid)] shadow-[0_24px_60px_rgba(23,22,15,0.22)] overflow-hidden">
          {/* ── Header ─────────────────────────────────────────────────────── */}
          <div className="flex items-start justify-between px-6 pt-6 pb-4 shrink-0 border-b border-[var(--color-hairline)]">
            <div>
              <h3 className="font-serif text-[19px] text-ink">Import Attendance Backup</h3>
              <p className="text-[13px] text-ink-muted mt-1">
                {step === STEP_UPLOAD  && 'Upload an attlog.dat or CSV attendance export.'}
                {step === STEP_PREVIEW && `${previewData?.totalPunches ?? 0} records found — review before importing.`}
                {step === STEP_DEVICE  && 'Select which machine to associate this data with.'}
                {step === STEP_DONE    && 'Import complete.'}
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-7 h-7 rounded-full flex items-center justify-center text-ink-muted hover:bg-[var(--color-hairline)] transition-colors"
            >
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>

          {/* Step indicator */}
          <div className="flex items-center gap-0 px-6 pt-4 shrink-0">
            {['Upload', 'Preview', 'Device', 'Done'].map((label, i) => (
              <div key={i} className="flex items-center gap-0">
                <div className={`flex items-center gap-1.5 text-[12px] font-medium transition-colors ${
                  step === i ? 'text-sage' : step > i ? 'text-ink-muted' : 'text-ink-muted opacity-40'
                }`}>
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold transition-colors ${
                    step > i  ? 'bg-sage text-white' :
                    step === i ? 'bg-sage-soft text-sage border border-sage/30' :
                    'bg-[var(--color-hairline)] text-ink-muted'
                  }`}>
                    {step > i ? '✓' : i + 1}
                  </div>
                  {label}
                </div>
                {i < 3 && <div className={`w-8 h-px mx-2 transition-colors ${step > i ? 'bg-sage/40' : 'bg-[var(--color-hairline-strong)]'}`} />}
              </div>
            ))}
          </div>

          {/* ── Body ───────────────────────────────────────────────────────── */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

            {/* ── STEP 0: Upload ── */}
            {step === STEP_UPLOAD && (
              <div className="space-y-4">

                {/* Drop zone */}
                <label
                  htmlFor="backup-file-input"
                  className="flex flex-col items-center justify-center gap-3 p-10 rounded-card border-2 border-dashed border-[var(--color-hairline-strong)] hover:border-sage/40 hover:bg-sage-soft/20 cursor-pointer transition-all text-center"
                >
                  <input
                    id="backup-file-input"
                    type="file"
                    accept=".dat,.txt,.csv,.log"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                  <div className="w-12 h-12 rounded-xl bg-[var(--color-hairline)] flex items-center justify-center text-ink-muted">
                    <Upload size={22} strokeWidth={1.5} />
                  </div>
                  <div>
                    <p className="text-[14px] font-medium text-ink">Click to upload or drag &amp; drop</p>
                    <p className="text-[12.5px] text-ink-muted mt-1">
                      Supports <code className="text-sage">attlog.dat</code>, <code className="text-sage">attlog.txt</code>, <code className="text-sage">.csv</code>
                    </p>
                  </div>
                  {loading && (
                    <div className="flex items-center gap-2 text-[13px] text-ink-muted">
                      <div className="w-4 h-4 rounded-full border-2 border-sage border-t-transparent animate-spin" />
                      Parsing file…
                    </div>
                  )}
                </label>

                {/* Error: encrypted backup */}
                {encryptedErr && (
                  <div className="rounded-card border border-[var(--color-hairline-strong)] p-5 bg-[var(--color-hairline)] space-y-3">
                    <div className="flex items-start gap-3">
                      <AlertTriangle size={16} strokeWidth={1.75} className="text-mauve mt-0.5 shrink-0" />
                      <div>
                        <p className="text-[13.5px] font-medium text-ink">Encrypted backup detected</p>
                        <p className="text-[12.5px] text-ink-secondary mt-1 leading-relaxed">
                          <strong>backupdata.dat</strong> is a ZKTeco proprietary encrypted archive and cannot be parsed directly. You need to export <code className="text-sage">attlog.dat</code> instead.
                        </p>
                      </div>
                    </div>
                    <div className="ml-7 space-y-1.5">
                      <p className="text-[12px] font-medium text-ink-muted uppercase tracking-wide">How to get attlog.dat</p>
                      <ol className="list-decimal list-inside space-y-1 text-[12.5px] text-ink-secondary">
                        <li>Insert a USB drive into the machine.</li>
                        <li>On the keypad: <strong>Menu → USB Manager → Download Attendance Logs.</strong></li>
                        <li>Retrieve the <strong>attlog.dat</strong> file from the USB drive.</li>
                        <li>Upload it here.</li>
                      </ol>
                    </div>
                  </div>
                )}

                {/* Generic error */}
                {error && !encryptedErr && (
                  <div className="flex items-center gap-2.5 p-4 rounded-control bg-mauve-soft text-mauve text-[13px]">
                    <AlertTriangle size={15} strokeWidth={1.75} className="shrink-0" />
                    {error}
                  </div>
                )}
              </div>
            )}

            {/* ── STEP 1: Preview ── */}
            {step === STEP_PREVIEW && previewData && (
              <div className="space-y-4">
                {/* File banner */}
                <div className="flex items-center gap-3 p-4 rounded-card border border-[var(--color-hairline-strong)] bg-[var(--color-hairline)]">
                  <div className="w-9 h-9 rounded-control bg-sage-soft flex items-center justify-center text-sage shrink-0">
                    <FileText size={16} strokeWidth={1.75} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13.5px] font-medium text-ink truncate">{previewData.fileName}</p>
                    <p className="text-[12px] text-ink-muted">{(previewData.fileSize / 1024).toFixed(1)} KB</p>
                  </div>
                  <label
                    htmlFor="backup-file-change"
                    className="text-[12.5px] text-ink-muted hover:text-ink cursor-pointer underline shrink-0"
                  >
                    Change
                    <input id="backup-file-change" type="file" accept=".dat,.txt,.csv,.log" onChange={handleFileChange} className="sr-only" />
                  </label>
                </div>

                {/* Stat row */}
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { icon: Database, label: 'Total records', value: previewData.totalPunches },
                    { icon: Users, label: 'Employees', value: previewData.distinctEmployeesCount },
                    {
                      icon: Calendar,
                      label: 'Date range',
                      value: previewData.dateRange?.start
                        ? `${previewData.dateRange.start} – ${previewData.dateRange.end}`
                        : '—',
                      small: true
                    },
                  ].map(({ icon: Icon, label, value, small }) => (
                    <div key={label} className="p-4 rounded-card border border-[var(--color-hairline-strong)] space-y-2">
                      <div className="flex items-center gap-1.5 text-[12px] text-ink-muted font-medium">
                        <Icon size={13} strokeWidth={1.75} />
                        {label}
                      </div>
                      <div className={`font-serif text-ink leading-none ${small ? 'text-[14px] mt-1' : 'text-[26px]'}`}>
                        {value}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Search bar */}
                <div className="flex items-center gap-2 h-10 px-3.5 rounded-control border border-[var(--color-hairline-strong)]">
                  <Search size={14} strokeWidth={1.75} className="text-ink-muted shrink-0" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                    placeholder="Search by employee ID or date…"
                    className="flex-1 text-[13.5px] text-ink bg-transparent placeholder:text-ink-muted focus:outline-none"
                  />
                </div>

                {/* Records table */}
                <div className="rounded-card border border-[var(--color-hairline-strong)] overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-[var(--color-hairline)]">
                      <tr>
                        {['#', 'Employee ID', 'Punch Time', 'Verify Mode'].map((h) => (
                          <th key={h} className="px-4 py-2.5 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-hairline)]">
                      {pageRecords.length > 0 ? pageRecords.map((r, idx) => (
                        <tr key={idx} className="hover:bg-[var(--color-hairline)] transition-colors">
                          <td className="px-4 py-2.5 text-[12px] text-ink-muted tabular-nums">
                            {(page - 1) * PAGE_SIZE + idx + 1}
                          </td>
                          <td className="px-4 py-2.5 text-[13px] font-medium text-ink tabular-nums">
                            {r.enroll_number}
                          </td>
                          <td className="px-4 py-2.5 text-[13px] text-ink-secondary font-mono">
                            {r.punch_time}
                          </td>
                          <td className="px-4 py-2.5 text-[12.5px] text-ink-muted">
                            {r.verify_mode === 1 ? 'Card' : r.verify_mode === 2 ? 'Password' : 'Biometric'}
                          </td>
                        </tr>
                      )) : (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-[13px] text-ink-muted italic">
                            No records match your search.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between text-[12.5px] text-ink-muted">
                    <span>
                      Showing {Math.min((page - 1) * PAGE_SIZE + 1, filtered.length)}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        disabled={page === 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="h-7 px-2.5 rounded-control border border-[var(--color-hairline-strong)] text-ink hover:bg-[var(--color-hairline)] disabled:opacity-40 disabled:cursor-not-allowed text-[12px]"
                      >
                        <ChevronLeft size={13} />
                      </button>
                      <span className="tabular-nums">Page {page} of {totalPages}</span>
                      <button
                        disabled={page === totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="h-7 px-2.5 rounded-control border border-[var(--color-hairline-strong)] text-ink hover:bg-[var(--color-hairline)] disabled:opacity-40 disabled:cursor-not-allowed text-[12px]"
                      >
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── STEP 2: Device selection ── */}
            {step === STEP_DEVICE && (
              <div className="space-y-3">
                <p className="text-[13.5px] text-ink-secondary leading-relaxed">
                  Which machine did this backup come from? This helps link the imported punches to the correct device. You can skip this step if unsure.
                </p>

                {/* None option */}
                <DeviceOption
                  label="No specific device"
                  sub="Punches won't be linked to a machine"
                  selected={selectedDeviceId === ''}
                  onSelect={() => setSelectedDeviceId('')}
                />

                {devices.map((d) => (
                  <DeviceOption
                    key={d.id}
                    label={d.name}
                    sub={d.ip_address ? `${d.ip_address}:${d.port || 4370}` : 'No IP configured'}
                    selected={selectedDeviceId === d.id}
                    onSelect={() => setSelectedDeviceId(d.id)}
                  />
                ))}

                {error && (
                  <div className="flex items-center gap-2.5 p-4 rounded-control bg-mauve-soft text-mauve text-[13px]">
                    <AlertTriangle size={15} strokeWidth={1.75} className="shrink-0" />
                    {error}
                  </div>
                )}
              </div>
            )}

            {/* ── STEP 3: Done ── */}
            {step === STEP_DONE && result && (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-4 rounded-card border border-[var(--color-hairline-strong)] bg-sage-soft">
                  <CheckCircle size={16} strokeWidth={1.75} className="text-sage mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[13.5px] font-medium text-ink">Import successful</p>
                    <p className="text-[12.5px] text-ink-secondary mt-1">{result.message}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="p-4 rounded-card border border-[var(--color-hairline-strong)]">
                    <p className="text-[12px] text-ink-muted font-medium">Records in file</p>
                    <p className="font-serif text-[26px] text-ink leading-none mt-1">{result.totalRecords}</p>
                  </div>
                  <div className="p-4 rounded-card border border-[var(--color-hairline-strong)]">
                    <p className="text-[12px] text-ink-muted font-medium">New punches added</p>
                    <p className="font-serif text-[26px] text-sage leading-none mt-1">{result.insertedCount}</p>
                  </div>
                </div>

                <p className="text-[12.5px] text-ink-muted">
                  Attendance records are being recomputed in the background. The Attendance page will reflect the changes shortly.
                </p>
              </div>
            )}
          </div>

          {/* ── Footer ─────────────────────────────────────────────────────── */}
          <div className="flex items-center justify-between px-6 py-4 border-t border-[var(--color-hairline)] shrink-0">
            <Button variant="ghost" onClick={step === STEP_UPLOAD ? onClose : () => setStep((s) => s - 1)} disabled={loading || step === STEP_DONE}>
              {step === STEP_UPLOAD ? 'Cancel' : 'Back'}
            </Button>

            <div className="flex items-center gap-2">
              {step === STEP_UPLOAD && (
                <p className="text-[12px] text-ink-muted">Select a file to continue</p>
              )}

              {step === STEP_PREVIEW && (
                <Button variant="primary" icon={ArrowRight} onClick={() => setStep(STEP_DEVICE)}>
                  Choose device
                </Button>
              )}

              {step === STEP_DEVICE && (
                <Button
                  variant="primary"
                  icon={loading ? undefined : Database}
                  onClick={handleImport}
                  disabled={loading}
                >
                  {loading ? (
                    <span className="flex items-center gap-2">
                      <span className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                      Importing…
                    </span>
                  ) : `Import ${previewData?.totalPunches ?? ''} punches`}
                </Button>
              )}

              {step === STEP_DONE && (
                <Button variant="primary" onClick={onClose}>
                  Done
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>,
    document.body
  );
}

// ─── Device selection row ─────────────────────────────────────────────────────
function DeviceOption({ label, sub, selected, onSelect }) {
  return (
    <button
      onClick={onSelect}
      className={`w-full flex items-center gap-3 p-4 rounded-card border text-left transition-colors ${
        selected
          ? 'border-sage bg-sage-soft'
          : 'border-[var(--color-hairline-strong)] hover:bg-[var(--color-hairline)]'
      }`}
    >
      <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
        selected ? 'border-sage' : 'border-[var(--color-hairline-strong)]'
      }`}>
        {selected && <div className="w-2 h-2 rounded-full bg-sage" />}
      </div>
      <div>
        <p className={`text-[13.5px] font-medium transition-colors ${selected ? 'text-sage' : 'text-ink'}`}>{label}</p>
        <p className="text-[12px] text-ink-muted mt-0.5">{sub}</p>
      </div>
    </button>
  );
}
