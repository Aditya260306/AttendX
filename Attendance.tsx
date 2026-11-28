import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import AttendanceHeader from './components/AttendanceHeader';
import AttendanceCalendar from './components/AttendanceCalendar';
import AttendanceLeaves from './components/AttendanceLeaves';
import BulkPunchModal from './components/BulkPunchModal';
import AttendanceHistory from './components/AttendanceHistory';
import { generateDateRangeArray, buildRoster, getDaysBetween } from './utils/attendance-helpers';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { getDashboardHeaders } from './utils/config';
interface AttendanceProps {
  employees: any[];
  logs: any[];
  leaves: any[];
  holidays: any[];
  settings: any;
  groups: any[];
  devices: any[];
  otOverrides: any[];
  onViewProfile: (id: number) => void;
  refreshData: (sync?: boolean, range?: { start: string; end: string }) => Promise<void>;
}

export default function Attendance({
  employees,
  logs,
  leaves,
  holidays,
  settings,
  groups,
  otOverrides,
  onViewProfile,
  refreshData,
}: AttendanceProps) {
  const [activeTab, setActiveTab] = useState<'calendar' | 'leaves' | 'history'>(() => (localStorage.getItem('attn_active_tab') as any) || 'calendar');
  const handleTabChange = (tab: 'calendar' | 'leaves' | 'payroll' | 'history') => {
    if (tab !== 'payroll') {
        setActiveTab(tab as 'calendar' | 'leaves' | 'history');
        localStorage.setItem('attn_active_tab', tab);
    }
  };

  const [startDate, setStartDate] = useState(() => {
    const saved = localStorage.getItem('attn_start_date');
    if (saved) return saved;
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [endDate, setEndDate] = useState(() => localStorage.getItem('attn_end_date') || new Date().toISOString().split('T')[0]);
  const [loading, setLoading] = useState(false);

  const [newLeave, setNewLeave] = useState({
    enroll_number: '',
    leave_type: 'PL',
    start_date: '',
    end_date: '',
    reason: '',
  });

  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [activeGroupFilter, setActiveGroupFilter] = useState(() => localStorage.getItem('attn_group_filter') || 'all');
  const [activeStatusFilter, setActiveStatusFilter] = useState(() => localStorage.getItem('attn_status_filter') || 'All');

  useEffect(() => {
    localStorage.setItem('attn_start_date', startDate);
    localStorage.setItem('attn_end_date', endDate);
  }, [startDate, endDate]);

  useEffect(() => {
    localStorage.setItem('attn_group_filter', activeGroupFilter);
  }, [activeGroupFilter]);

  useEffect(() => {
    localStorage.setItem('attn_status_filter', activeStatusFilter);
  }, [activeStatusFilter]);

  const dateRangeArray = useMemo(() => generateDateRangeArray(startDate, endDate), [startDate, endDate]);

  const roster = useMemo(() => {
    if (!employees.length) return [];
    return buildRoster(employees, logs, leaves, holidays, settings, dateRangeArray, groups, otOverrides);
  }, [employees, logs, leaves, holidays, settings, dateRangeArray, groups, otOverrides]);

  const filteredRoster = useMemo(() => {
    return roster.filter(emp => {
      const activeGroupObj = groups.find(g => String(g.id) === String(activeGroupFilter));
      const isGroupMatched =
        activeGroupFilter === 'all' ||
        (activeGroupObj && activeGroupObj.employeeIds.some((id: any) => Number(id) === Number(emp.enroll_number)));
      if (!isGroupMatched) return false;
      if (activeStatusFilter === 'All') return true;
      if (activeStatusFilter === 'Absentees') return emp.summary.A > 0;
      if (activeStatusFilter === 'Late Arrivals') return emp.summary.L > 0;
      return true;
    });
  }, [roster, activeGroupFilter, activeStatusFilter, groups]);

  const toggleCellSelection = useCallback((enrollNumber: string, dateStr: string) => {
    const key = `${enrollNumber}:${dateStr}`;
    setSelectedCells(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => setSelectedCells(new Set()), []);

  const handleExport = async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Monthly Attendance');

    // Setup Columns
    const columns = [
      { header: 'Employee ID', key: 'id', width: 15 },
      { header: 'Name', key: 'name', width: 25 },
      ...dateRangeArray.map(d => {
        const dateObj = new Date(d);
        return { 
          header: `${dateObj.getDate()}/${dateObj.getMonth() + 1}`, 
          key: d, 
          width: 10 
        };
      })
    ];
    worksheet.columns = columns;
    worksheet.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];

    // Style Header
    const headerRow = worksheet.getRow(1);
    headerRow.height = 30;
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, size: 11 };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' }
      };
    });

    const getXlsxColor = (status: string, isManual?: boolean) => {
      if (isManual) return { bg: 'FFF5F3FF', text: 'FF7C3AED' };
      switch (status) {
        case 'P': return { bg: 'FFF0F9FF', text: 'FF0369A1' };
        case 'A': return { bg: 'FFFFF1F2', text: 'FFBE123C' };
        case 'L': return { bg: 'FFFFFBEB', text: 'FFB45309' };
        case 'HD': return { bg: 'FFFDF2F8', text: 'FFBE185D' };
        case 'PL': return { bg: 'FFECFDF5', text: 'FF047857' };
        case 'CH': return { bg: 'FFEEF2FF', text: 'FF4338CA' };
        default: return null;
      }
    };

    const formatTime = (isoStr: string | null) => {
      if (!isoStr) return null;
      try {
        const d = new Date(isoStr);
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
      } catch { return null; }
    };

    // Add Rows
    filteredRoster.forEach(emp => {
      const rowData: any = {
        id: emp.enroll_number,
        name: emp.name
      };
      
      emp.days.forEach((d: any) => {
        const inTime = formatTime(d.checkIn);
        const outTime = formatTime(d.checkOut);
        let content = d.status;
        if (inTime) {
          content = inTime + (outTime ? ` - ${outTime}` : '');
        }
        rowData[d.dateStr] = d.isManual ? `[M] ${content}` : content;
      });

      const row = worksheet.addRow(rowData);
      row.height = 25;

      // Style ID and Name cells
      const idCell = row.getCell(1);
      const nameCell = row.getCell(2);
      [idCell, nameCell].forEach((c, i) => {
        c.alignment = { vertical: 'middle' };
        c.font = { size: 10 };
        if (i === 1) c.font.bold = true;
      });

      // Style Attendance Cells
      emp.days.forEach((d: any, idx: number) => {
        const cell = row.getCell(idx + 3);
        const colors = getXlsxColor(d.status, d.isManual);
        
        if (colors) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.bg } };
          cell.font = { color: { argb: colors.text }, bold: true, size: 9 };
        } else {
          cell.font = { color: { argb: 'FF94A3B8' }, size: 9 };
        }
        
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
        };
      });
    });

    // Freeze ID and Name columns
    worksheet.views = [
      { state: 'frozen', xSplit: 2, ySplit: 1 }
    ];

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveAs(blob, `Attendance_Report_${startDate}_to_${endDate}.xlsx`);
  };

  const handleRefresh = async () => {
    setLoading(true);
    await refreshData();
    setLoading(false);
  };

  const handleBulkPunchSave = async (checkIn: string, checkOut: string) => {
    const rosterPayload = Array.from(selectedCells).map(key => {
      const [enroll_number, date] = key.split(':');
      return { enroll_number, date };
    });

    setIsSaving(true);
    try {
      const response = await fetch('/api/logs/bulk-punch', {
        method: 'POST',
        headers: getDashboardHeaders(),
        body: JSON.stringify({ roster: rosterPayload, checkIn, checkOut }),
      });

      if (response.ok) {
        alert(`Successfully regularized ${rosterPayload.length} records.`);
        setSelectedCells(new Set());
        setIsBulkModalOpen(false);
        await refreshData();
      } else {
        alert('Failed to save manual punches.');
      }
    } catch (error) {
      console.error(error);
      alert('Network error while saving punches.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLeave.enroll_number || !newLeave.start_date || !newLeave.end_date) {
      alert('Please fill in all required fields.');
      return;
    }

    const daysRequested = getDaysBetween(newLeave.start_date, newLeave.end_date);
    const selectedEmp = employees.find(emp => emp.enroll_number.toString() === newLeave.enroll_number);
    const isGlobal = newLeave.enroll_number === '0';

    const payload: any = {
      ...newLeave,
      enroll_number: 0,
      employee_name: isGlobal ? 'Entire Workforce' : selectedEmp?.name || 'Unknown',
      leave_type: isGlobal ? 'CH' : 'PL',
      status: 'APPROVED',
    };

    if (!isGlobal) payload.enroll_number = Number(newLeave.enroll_number);

    try {
      setLoading(true);
      const response = await fetch('/api/leaves', {
        method: 'POST',
        headers: getDashboardHeaders(),
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        alert(`Success: ${daysRequested} days leave granted.`);
        setNewLeave({ enroll_number: '', leave_type: 'CL', start_date: '', end_date: '', reason: '' });
        await refreshData();
      }
    } catch (error) {
      console.error('Connection Error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteLeave = async (id: number) => {
    if (!window.confirm('Are you sure you want to revoke this leave?')) return;
    try {
      setLoading(true);
      const response = await fetch(`/api/leaves/${id}`, { 
        method: 'DELETE',
        headers: getDashboardHeaders()
      });
      if (response.ok) await refreshData();
    } catch (error) {
      console.error('Delete Error:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full w-full overflow-hidden bg-transparent">
      <div className="flex h-full w-full flex-col overflow-hidden bg-white">
        <AttendanceHeader
          activeTab={activeTab}
          setActiveTab={handleTabChange}
          startDate={startDate}
          setStartDate={setStartDate}
          endDate={endDate}
          setEndDate={setEndDate}
          loading={loading}
          onRefresh={handleRefresh}
          onExport={handleExport}
          groups={groups}
          activeGroupFilter={activeGroupFilter}
          setActiveGroupFilter={setActiveGroupFilter}
          activeStatusFilter={activeStatusFilter}
          setActiveStatusFilter={setActiveStatusFilter}
        />

        <div className="flex-1 min-h-0 overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="h-full w-full"
            >
              {activeTab === 'calendar' && (
                <AttendanceCalendar
                  dateRangeArray={dateRangeArray}
                  filteredRoster={filteredRoster}
                  loading={loading}
                  selectedCells={selectedCells}
                  toggleCellSelection={toggleCellSelection}
                  clearSelection={clearSelection}
                  onBulkPunch={() => setIsBulkModalOpen(true)}
                  onViewProfile={onViewProfile}
                  onDownloadEmployees={() => refreshData(true)}
                  containerVariants={{}}
                  itemVariants={{}}
                />
              )}

              {activeTab === 'leaves' && (
                <AttendanceLeaves
                  leaves={leaves}
                  employees={filteredRoster}
                  newLeave={newLeave}
                  setNewLeave={setNewLeave}
                  handleConfirmLeave={handleConfirmLeave}
                  handleDeleteLeave={handleDeleteLeave}
                  onViewProfile={onViewProfile}
                  loading={loading}
                  containerVariants={{}}
                  itemVariants={{}}
                />
              )}

              {activeTab === 'history' && (
                <AttendanceHistory />
              )}

              {activeTab === 'history' && (
                <AttendanceHistory />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <BulkPunchModal
          isOpen={isBulkModalOpen}
          onClose={() => setIsBulkModalOpen(false)}
          selectedCount={selectedCells.size}
          onSave={handleBulkPunchSave}
          loading={isSaving}
        />
      </div>
    </div>
  );
}
