import React, { useState } from 'react';
import { 
  CalendarCheck, Phone, User, Clock, CheckCircle2, 
  XCircle, Search, Filter, RefreshCw, AlertCircle, ShieldCheck
} from 'lucide-react';

export default function AppointmentTable({ appointments, onCancelAppointment, updatedRowId }) {
  const [searchPhone, setSearchPhone] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = appointments.filter((apt) => {
    const matchesPhone = searchPhone.trim() === '' || 
      (apt.patient_phone && apt.patient_phone.includes(searchPhone.trim())) ||
      (apt.normalized_phone && apt.normalized_phone.includes(searchPhone.trim())) ||
      (apt.patient_name && apt.patient_name.toLowerCase().includes(searchPhone.toLowerCase()));
      
    const matchesStatus = statusFilter === 'ALL' || apt.status === statusFilter;
    return matchesPhone && matchesStatus;
  });

  return (
    <div className="glass-panel rounded-3xl p-6 border border-slate-800 shadow-xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-bold text-white tracking-tight">Active Bookings Registry</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Appointments identified strictly by caller's spoken phone number
          </p>
        </div>

        {/* Search and Filters */}
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input 
              type="text"
              value={searchPhone}
              onChange={(e) => setSearchPhone(e.target.value)}
              placeholder="Search phone or patient..."
              className="pl-8 pr-3 py-1.5 bg-slate-900/90 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 w-44 sm:w-56"
            />
          </div>

          <div className="flex bg-slate-900/90 p-1 rounded-xl border border-slate-800">
            {['ALL', 'CONFIRMED', 'CANCELLED'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
                  statusFilter === st
                    ? 'bg-cyan-500/20 text-cyan-300 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800/80 text-slate-400 font-mono text-[11px]">
              <th className="pb-3 font-semibold">REF ID</th>
              <th className="pb-3 font-semibold">PATIENT / SPOKEN PHONE</th>
              <th className="pb-3 font-semibold">DOCTOR & SPECIALTY</th>
              <th className="pb-3 font-semibold">DATE & TIME</th>
              <th className="pb-3 font-semibold">STATUS</th>
              <th className="pb-3 font-semibold text-right">VOICE ACTION</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/50">
            {filtered.map((apt) => {
              const isConfirmed = apt.status === 'CONFIRMED';
              const isHighlighted = updatedRowId === apt.id;

              return (
                <tr 
                  key={apt.id}
                  className={`transition-colors hover:bg-slate-800/30 ${
                    isHighlighted ? 'highlight-pulse' : ''
                  }`}
                >
                  {/* Ref ID */}
                  <td className="py-3.5 font-mono text-emerald-400 font-semibold">
                    {apt.id}
                  </td>

                  {/* Patient & Phone */}
                  <td className="py-3.5">
                    <div className="font-semibold text-white">{apt.patient_name || 'Inbound Caller'}</div>
                    <div className="flex items-center gap-1.5 text-slate-400 text-[11px] mt-0.5">
                      <Phone className="w-3 h-3 text-emerald-400" />
                      <span className="font-mono text-slate-300 font-bold tracking-wide">
                        {apt.patient_phone}
                      </span>
                      <span className="text-[9px] bg-emerald-500/10 text-emerald-400 px-1 rounded flex items-center gap-0.5" title="Verified by caller voice out loud">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        voice-verified
                      </span>
                    </div>
                  </td>

                  {/* Doctor & Specialty */}
                  <td className="py-3.5">
                    <div className="font-semibold text-white">{apt.doctor_name}</div>
                    <div className="text-[11px] text-slate-400">{apt.specialty}</div>
                  </td>

                  {/* Date & Time */}
                  <td className="py-3.5 font-mono">
                    <div className="text-white font-medium">{apt.appointment_date}</div>
                    <div className="text-emerald-400 text-[11px] font-semibold">{apt.time_slot}</div>
                  </td>

                  {/* Status Pill */}
                  <td className="py-3.5">
                    {isConfirmed ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        <CheckCircle2 className="w-3 h-3" />
                        CONFIRMED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                        <XCircle className="w-3 h-3" />
                        CANCELLED
                      </span>
                    )}
                  </td>

                  {/* Action */}
                  <td className="py-3.5 text-right">
                    {isConfirmed ? (
                      <button
                        onClick={() => onCancelAppointment && onCancelAppointment(apt)}
                        className="px-2.5 py-1 rounded-lg text-[11px] text-rose-400 hover:text-white bg-rose-500/10 hover:bg-rose-500 border border-rose-500/20 transition-all font-medium"
                        title="Cancel appointment"
                      >
                        Cancel Slot
                      </button>
                    ) : (
                      <span className="text-slate-600 font-mono text-[11px]">Released</span>
                    )}
                  </td>
                </tr>
              );
            })}

            {filtered.length === 0 && (
              <tr>
                <td colSpan="6" className="py-8 text-center text-slate-500">
                  <AlertCircle className="w-6 h-6 mx-auto mb-1 text-slate-600" />
                  No appointments found matching your search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
