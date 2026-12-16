import React, { useState, useEffect } from 'react';
import Sidebar from '../../components/ui/Sidebar';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import {
  IndianRupee,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Printer,
  Download,
  CreditCard,
  Building,
  Calendar,
  ShieldCheck,
  RefreshCw,
  QrCode
} from 'lucide-react';
import { getCollectionStudentDetails } from '../../services/feesService';

const formatINR = (val) => {
  const num = Number(val || 0);
  return '₹ ' + num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
};

export default function StudentFeesPage() {
  const { user } = useAuth();
  const [feeData, setFeeData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);

  const studentName = user?.name || 'Student';
  const studentId = user?.studentDbId || user?.studentId || user?.id || '';

  const loadFees = async () => {
    if (!studentId) return;
    setIsLoading(true);
    try {
      const res = await getCollectionStudentDetails(studentId);
      if (res && res.success && res.data) {
        setFeeData(res.data);
      } else {
        setFeeData({
          student: {
            name: studentName,
            studentId,
            standard: user?.standard || '-',
            section: user?.section || '-',
            annualPayable: 0,
            totalPaid: 0,
            totalDue: 0,
            previousYearBalance: 0
          },
          structure: { items: [] },
          receipts: []
        });
      }
    } catch (err) {
      console.warn('Could not load online fees:', err);
      setFeeData({
        student: {
          name: studentName,
          studentId,
          standard: user?.standard || '-',
          section: user?.section || '-',
          annualPayable: 0,
          totalPaid: 0,
          totalDue: 0,
          previousYearBalance: 0
        },
        structure: { items: [] },
        receipts: []
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadFees();
  }, [studentId]);

  const student = feeData?.student || {
    name: studentName,
    studentId,
    standard: user?.standard || '-',
    section: user?.section || '-',
    annualPayable: 0,
    totalPaid: 0,
    totalDue: 0
  };

  const receipts = feeData?.receipts || [];
  const items = feeData?.structure?.items || [];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[#1F2937] flex flex-col lg:flex-row font-sans">
      <Sidebar />

      <main className="flex-1 min-w-0 bg-[var(--bg)] p-4 sm:p-6 lg:p-8 overflow-y-auto pb-24 lg:pb-8">
        <div className="max-w-7xl mx-auto space-y-6">

            {/* Premium Header Banner */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 md:p-6 text-[#1F2937] shadow-subtle border border-[#E4E2DA]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/20 text-[var(--accent)] text-[10px] sm:text-xs font-bold tracking-wider uppercase">
                    <IndianRupee className="w-3.5 h-3.5" />
                    <span>Tuition & Fee Portal</span>
                  </div>
                  <h1 className="text-lg sm:text-xl md:text-2xl font-black tracking-tight text-[#1F2937] leading-tight break-words">
                    Fees Due & Payment Receipts
                  </h1>
                  <p className="text-xs sm:text-sm text-[#5B6676] max-w-2xl font-normal leading-relaxed">
                    View active academic year fee schedule, outstanding installments, payment history, and instant downloadable fee receipts.
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    onClick={loadFees}
                    disabled={isLoading}
                    className="px-4 py-2.5 bg-[#F3F1EA] hover:bg-[#E4E2DA] text-[#1F2937] font-bold text-xs rounded-xl border border-[#E4E2DA] transition-all flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>

                  <button
                    onClick={() => setShowPayModal(true)}
                    className="px-4 py-2.5 bg-[#2F7D5B] hover:bg-[#25684A] text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Pay Outstanding Online</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Financial Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 animate-fadeIn">
              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-2">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">Total Annual Fee</span>
                <div className="text-3xl font-black text-slate-900">
                  {formatINR(student.annualPayable)}
                </div>
                <p className="text-xs text-slate-500 font-semibold">Session 2026-2027 (Grade {student.standard}-{student.section})</p>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-2">
                <span className="text-[10px] font-black text-emerald-700 uppercase tracking-wider block">Total Amount Paid</span>
                <div className="text-3xl font-black text-emerald-700">
                  {formatINR(student.totalPaid)}
                </div>
                <p className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Verified & cleared by accounts
                </p>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-2">
                <span className="text-[10px] font-black text-rose-700 uppercase tracking-wider block">Total Outstanding Due</span>
                <div className={`text-3xl font-black ${Number(student.totalDue || 0) > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                  {formatINR(student.totalDue)}
                </div>
                <p className="text-xs text-slate-500 font-semibold">
                  {Number(student.totalDue || 0) > 0 ? 'Due by 15 November 2026' : 'No pending dues for current term'}
                </p>
              </div>
            </div>

            {/* Layout: Left (Fee Heads Schedule), Right (Receipts History) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fadeIn">

              {/* Left Column (7 cols): Fee Structure Breakdown */}
              <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-extrabold text-slate-900 text-base">Current Fee Schedule</h3>
                    <p className="text-xs text-slate-400 font-semibold">Breakdown of tuition, labs, and activity heads</p>
                  </div>
                  <span className="text-xs font-bold text-slate-500">2026-2027</span>
                </div>

                <div className="space-y-3">
                  {items.length === 0 ? (
                    <div className="text-center py-8 px-4 bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                      No fee structure assigned yet for Grade {student.standard}-{student.section}.
                    </div>
                  ) : items.map((it, idx) => {
                    const isPaid = it.status === 'Paid' || (Number(student.totalDue || 0) === 0);
                    return (
                      <div
                        key={idx}
                        className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-indigo-300 transition-all"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-indigo-100 text-indigo-900 border border-indigo-200">
                              {it.frequency || 'Annual'}
                            </span>
                            <h4 className="font-black text-slate-900 text-sm">{it.headName || it.name}</h4>
                          </div>
                          {it.dueDate && (
                            <p className="text-[11px] text-slate-500 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" /> Due Date: <strong className="text-slate-700">{it.dueDate}</strong>
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-4">
                          <span className="text-base font-black text-slate-900 font-mono">
                            {formatINR(it.amount)}
                          </span>
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${
                              isPaid
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}
                          >
                            {isPaid ? 'PAID' : 'DUE'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right Column (5 cols): Official Payment Receipts */}
              <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-5 h-5 text-indigo-900" />
                    <div>
                      <h3 className="font-extrabold text-slate-900 text-base">Payment Receipts</h3>
                      <p className="text-xs text-slate-400 font-semibold">Official stamped payment vouchers</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-emerald-600">{receipts.length} Receipts</span>
                </div>

                {receipts.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-slate-500">
                    <p className="text-xs font-bold">No payment receipts issued yet.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {receipts.map((rcp) => (
                      <div
                        key={rcp.id}
                        className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 hover:border-indigo-300 transition-all"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[10px] font-mono font-bold text-indigo-900 uppercase">
                              Receipt #{rcp.receiptNumber}
                            </span>
                            <div className="text-lg font-black text-slate-900 font-mono mt-0.5">
                              {formatINR(rcp.paidAmount)}
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-black uppercase">
                            {rcp.status}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200 text-slate-500">
                          <span>{rcp.paymentDate} • {rcp.paymentMode}</span>
                          <button
                            onClick={() => window.print()}
                            className="text-[11px] font-bold text-indigo-900 flex items-center gap-1 hover:underline"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Print Voucher</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

            </div>

          </div>
        </main>

      {/* Online Payment Modal */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full border border-slate-200 shadow-2xl space-y-5 animate-scaleUp">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-indigo-900" />
                <span>Pay Outstanding Dues</span>
              </h3>
              <button onClick={() => setShowPayModal(false)} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-1">
              <span className="text-xs font-bold text-slate-500 uppercase">Payable Amount</span>
              <div className="text-3xl font-black text-indigo-900">{formatINR(student.totalDue || 12500)}</div>
              <p className="text-[11px] text-slate-500">Student: {student.name} ({student.standard}-{student.section})</p>
            </div>

            {/* UPI QR & Payment Gateways */}
            <div className="p-4 rounded-2xl border border-indigo-100 bg-indigo-50/50 text-center space-y-3">
              <div className="w-32 h-32 bg-white p-2 rounded-2xl border border-indigo-200 mx-auto flex items-center justify-center shadow-xs">
                <QrCode className="w-24 h-24 text-indigo-950" />
              </div>
              <p className="text-xs font-bold text-indigo-950">Scan via UPI App (GPay, PhonePe, Paytm, BHIM)</p>
              <p className="text-[10px] font-mono text-slate-500">UPI ID: qelvora.fees@icici</p>
            </div>

            <div className="pt-2 flex gap-3">
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  toast.success('Online Payment simulated successfully! Digital Receipt RCP/26/1340 generated.');
                  setShowPayModal(false);
                }}
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs shadow-md"
              >
                Simulate Successful Pay
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
