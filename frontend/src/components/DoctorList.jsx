import React, { useState } from 'react';
import { Stethoscope, Calendar, Clock, Star, MapPin, DollarSign, Lock, Check } from 'lucide-react';
import { sounds } from '../utils/audio';

export default function DoctorList({ doctors, onSlotClick }) {
  const [selectedDateIndex, setSelectedDateIndex] = useState(0);

  // Extract unique dates dynamically from doctor slots
  const uniqueDates = Array.from(
    new Set(doctors.flatMap(d => (d.slots || []).map(s => s.slot_date)))
  ).sort();

  const dates = uniqueDates.length > 0
    ? uniqueDates.slice(0, 3).map((dStr, idx) => ({
        label: idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : 'Day After',
        dateStr: dStr
      }))
    : [{ label: 'Today', dateStr: new Date().toISOString().split('T')[0] }];

  const currentDateStr = dates[selectedDateIndex]?.dateStr || dates[0]?.dateStr;

  return (
    <div className="titanium-panel rounded-3xl p-6 sm:p-7">
      
      {/* Header & Date Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <h2 className="text-base font-bold text-white tracking-tight uppercase font-mono text-[13px]">
              Physicians & Consultation Schedule
            </h2>
          </div>
          <p className="text-xs text-zinc-400 mt-0.5">
            Real-time outpatient availability across clinic departments
          </p>
        </div>

        {/* Minimal Date Capsule Switcher */}
        <div className="flex items-center bg-[#0a0f1d] p-1 rounded-2xl border border-white/[0.08] self-start sm:self-auto">
          {dates.map((d, idx) => (
            <button
              key={d.dateStr}
              onClick={() => { sounds.playClick(); setSelectedDateIndex(idx); }}
              className={`px-3.5 py-1.5 rounded-xl text-xs transition-all font-medium ${
                selectedDateIndex === idx
                  ? 'bg-emerald-400 text-black font-semibold shadow-sm'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grid of Clinicians */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {doctors.map((doc) => {
          const dateSlots = (doc.slots || []).filter(s => s.slot_date === currentDateStr);
          const availableCount = dateSlots.filter(s => s.is_available === 1).length;

          return (
            <div 
              key={doc.id}
              className="titanium-card rounded-2xl p-4 sm:p-5 transition-all group"
            >
              <div className="flex items-start gap-4">
                <div className="relative">
                  <img 
                    src={doc.avatar} 
                    alt={doc.name} 
                    onError={(e) => {
                      e.target.onerror = null;
                      e.target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(doc.name)}&background=0F172A&color=34D399&bold=true`;
                    }}
                    className="w-14 h-14 rounded-2xl object-cover border border-white/10 shadow-md flex-shrink-0 bg-slate-900"
                  />
                  <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-[#0e1422]" />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white truncate group-hover:text-emerald-400 transition-colors">
                      {doc.name}
                    </h3>
                    <span className="text-[11px] text-amber-300 font-semibold flex items-center gap-1 font-mono">
                      ★ {doc.rating}
                    </span>
                  </div>

                  <p className="text-xs text-emerald-400 font-medium mt-0.5">{doc.specialty}</p>

                  <div className="flex items-center gap-3 text-[11px] text-zinc-400 mt-1">
                    <span className="truncate">{doc.room}</span>
                    <span>•</span>
                    <span className="font-mono text-zinc-300">{doc.fee}</span>
                  </div>
                </div>
              </div>

              {/* Slots Section */}
              <div className="mt-4 pt-3.5 border-t border-white/[0.06]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-zinc-400 font-medium">Available Openings</span>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                    availableCount > 0 
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                      : 'bg-zinc-800 text-zinc-500'
                  }`}>
                    {availableCount} open
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {dateSlots.map((s, sIdx) => {
                    const isAvailable = s.is_available === 1;
                    return (
                      <button
                        key={sIdx}
                        disabled={!isAvailable}
                        onClick={() => {
                          sounds.playClick();
                          if (onSlotClick) onSlotClick(doc, s.time_slot, currentDateStr);
                        }}
                        className={`slot-pill text-xs px-3 py-1.5 rounded-xl font-mono transition-all flex items-center gap-1.5 ${
                          isAvailable
                            ? 'bg-white/[0.05] hover:bg-emerald-400 hover:text-black text-zinc-200 border border-white/[0.08] hover:border-emerald-400 cursor-pointer'
                            : 'bg-white/[0.02] text-zinc-600 border border-transparent cursor-not-allowed line-through'
                        }`}
                        title={isAvailable ? `Click to call Clara for ${s.time_slot}` : 'Slot already booked'}
                      >
                        {isAvailable ? null : <Lock className="w-2.5 h-2.5 opacity-60" />}
                        <span>{s.time_slot}</span>
                      </button>
                    );
                  })}
                  {dateSlots.length === 0 && (
                    <span className="text-xs text-zinc-500 italic py-1">No schedule for this date</span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
