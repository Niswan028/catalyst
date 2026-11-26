import React, { useState } from 'react';
import { 
  CalendarCheck, Phone, Search, CheckCircle2, 
  XCircle, ShieldCheck, X
} from 'lucide-react';
import { sounds } from '../utils/audio';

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
    <div className="titanium-panel rounded-3xl p-6 sm:p-7">
      
      {/* Table Header and Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-cyan-400" />
            <h2 className="text-base font-bold text-white tracking-tight uppercase font-mono text-[13px]">
              Confirmed Appointments Directory
            </h2>
          </div>
          <p className="text-xs text-zinc-400 mt-0.5">
            Voice-booked clinical schedule roster & patient records
          </p>
        </div>

        {/* Search & Status Filters */}
        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input 
              type="text"
              value={searchPhone}
              onChange={(e) => setSearchPhone(e.target.value)}
              placeholder="Search by phone..."
              className="pl-8 pr-7 py-1.5 bg-[#0a0f1d] border border-white/[0.08] rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-500 w-40 sm:w-48 transition-colors"
            />
            {searchPhone && (
              <button 
                onClick={() => setSearchPhone('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex bg-[#0a0f1d] p-1 rounded-xl border border-white/[0.08]">
            {['ALL', 'CONFIRMED', 'CANCELLED'].map((st) => (
              <button
                key={st}
                onClick={() => { sounds.playClick(); setStatusFilter(st); }}
                className={`px-3 py-1 rounded-lg text-[11px] font-medium transition-all ${
                  statusFilter === st
                    ? 'bg-white/10 text-white font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Roster Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-zinc-500 font-mono text-[10px] tracking-wider uppercase">
              <th className="pb-3 font-semibold">Pass ID</th>
              <th className="pb-3 font-semibold">Patient & Verified Phone</th>
              <th className="pb-3 font-semibold">Clinician & Department</th>
              <th className="pb-3 font-semibold">Date & Time</th>
              <th className="pb-3 font-semibold">Status</th>
              <th className="pb-3 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {filtered.map((apt) => {
              const isConfirmed = apt.status === 'CONFIRMED';
              const isHighlighted = updatedRowId === apt.id;

              return (
                <tr 
                  key={apt.id}
                  className={`transition-colors hover:bg-white/[0.02] ${
                    isHighlighted ? 'highlight-luminous' : ''
                  }`}
                >
                  {/* Reference ID */}
                  <td className="py-3.5 font-mono text-emerald-400 font-semibold">
                    {apt.id}
                  </td>

                  {/* Patient & Verified Phone */}
                  <td className="py-3.5">
                    <div className="font-semibold text-white">{apt.patient_name || 'Caller'}</div>
                    <div className="flex items-center gap-1.5 text-zinc-400 text-[11px] mt-0.5">
                      <span className="font-mono text-zinc-300 font-semibold tracking-wide">
                        {apt.patient_phone}
                      </span>
                      <span className="text-[9px] bg-emerald-500/10 text-emerald-400 px-1.5 py-0.5 rounded flex items-center gap-0.5 font-mono">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        verified
                      </span>
                    </div>
                  </td>

                  {/* Clinician */}
                  <td className="py-3.5">
                    <div className="font-semibold text-white">{apt.doctor_name}</div>
                    <div className="text-[11px] text-zinc-400">{apt.specialty}</div>
                  </td>

                  {/* Schedule */}
                  <td className="py-3.5 font-mono">
                    <div className="text-zinc-200">{apt.appointment_date}</div>
                    <div className="text-emerald-400 text-[11px] font-semibold">{apt.time_slot}</div>
                  </td>

                  {/* Status */}
                  <td className="py-3.5">
                    {isConfirmed ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono">
                        <CheckCircle2 className="w-3 h-3" />
                        CONFIRMED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20 font-mono">
                        <XCircle className="w-3 h-3" />
                        CANCELLED
                      </span>
                    )}
                  </td>

                  {/* Cancel Action */}
                  <td className="py-3.5 text-right">
                    {isConfirmed ? (
                      <button
                        onClick={() => {
                          sounds.playClick();
                          if (onCancelAppointment) onCancelAppointment(apt);
                        }}
                        className="px-2.5 py-1 rounded-lg text-[11px] text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 border border-white/[0.08] hover:border-rose-500/30 transition-all font-medium"
                      >
                        Release Slot
                      </button>
                    ) : (
                      <span className="text-zinc-600 font-mono text-[11px]">Released</span>
                    )}
                  </td>
                </tr>
              );
            })}

            {filtered.length === 0 && (
              <tr>
                <td colSpan="6" className="py-8 text-center text-zinc-500 italic">
                  No appointments found matching search criteria.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
