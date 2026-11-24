import React, { useState } from 'react';
import { Stethoscope, Calendar, Clock, Star, MapPin, DollarSign, UserCheck, Sparkles } from 'lucide-react';

export default function DoctorList({ doctors, onSlotClick }) {
  const [selectedDateIndex, setSelectedDateIndex] = useState(0);

  // Extract unique dates dynamically from doctor slots to guarantee 100% match with database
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
    <div className="glass-panel rounded-3xl p-6 border border-slate-800 shadow-xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Stethoscope className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-bold text-white tracking-tight">Physicians & Open Slots</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Real-time doctor schedules synchronized with Pipecat voice pipeline
          </p>
        </div>

        {/* Date Selector Tabs */}
        <div className="flex items-center bg-slate-900/90 p-1 rounded-2xl border border-slate-800 self-start sm:self-auto">
          {dates.map((d, idx) => (
            <button
              key={d.dateStr}
              onClick={() => setSelectedDateIndex(idx)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-all ${
                selectedDateIndex === idx
                  ? 'bg-emerald-500 text-slate-950 shadow-md font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>

      {/* Doctors Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {doctors.map((doc) => {
          // Filter slots for current selected date
          const dateSlots = (doc.slots || []).filter(s => s.slot_date === currentDateStr);
          const availableCount = dateSlots.filter(s => s.is_available === 1).length;

          return (
            <div 
              key={doc.id}
              className="bg-slate-900/60 rounded-2xl p-4 border border-slate-800/80 hover:border-emerald-500/30 transition-all group"
            >
              <div className="flex items-start gap-3.5">
                <img 
                  src={doc.avatar} 
                  alt={doc.name} 
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(doc.name)}&background=0D9488&color=fff&bold=true`;
                  }}
                  className="w-14 h-14 rounded-2xl object-cover border border-slate-700 shadow-md flex-shrink-0 bg-slate-800"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white truncate group-hover:text-emerald-400 transition-colors">
                      {doc.name}
                    </h3>
                    <span className="flex items-center gap-1 text-[11px] text-amber-400 font-semibold bg-amber-400/10 px-2 py-0.5 rounded-full">
                      <Star className="w-3 h-3 fill-amber-400" />
                      {doc.rating}
                    </span>
                  </div>

                  <p className="text-xs text-emerald-400 font-medium">{doc.specialty}</p>

                  <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-1">
                    <span className="flex items-center gap-1 truncate">
                      <MapPin className="w-3 h-3 text-slate-500" />
                      {doc.room}
                    </span>
                    <span>•</span>
                    <span>{doc.experience}</span>
                  </div>
                </div>
              </div>

              {/* Slots Section */}
              <div className="mt-3.5 pt-3 border-t border-slate-800/80">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
                    <Clock className="w-3 h-3 text-emerald-400" />
                    Available Times:
                  </span>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                    availableCount > 0 
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                  }`}>
                    {availableCount} {availableCount === 1 ? 'slot' : 'slots'} open
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {dateSlots.map((s, sIdx) => {
                    const isAvailable = s.is_available === 1;
                    return (
                      <button
                        key={sIdx}
                        disabled={!isAvailable}
                        onClick={() => onSlotClick && onSlotClick(doc, s.time_slot, currentDateStr)}
                        className={`text-xs px-2.5 py-1 rounded-lg font-mono transition-all flex items-center gap-1 ${
                          isAvailable
                            ? 'bg-slate-800 hover:bg-emerald-500/20 text-slate-200 hover:text-emerald-300 border border-slate-700 hover:border-emerald-500/40 cursor-pointer'
                            : 'bg-slate-900/40 text-slate-600 border border-slate-800/50 line-through cursor-not-allowed'
                        }`}
                        title={isAvailable ? `Click to mention ${s.time_slot} to Clara` : 'Booked'}
                      >
                        {s.time_slot}
                      </button>
                    );
                  })}
                  {dateSlots.length === 0 && (
                    <span className="text-xs text-slate-500 italic">No schedule published for this date</span>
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
