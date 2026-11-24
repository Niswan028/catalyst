import React, { useState, useEffect, useRef } from 'react';
import { 
  PhoneCall, RefreshCw, Stethoscope, ShieldCheck, Activity, 
  Sparkles, Layers, Cpu, Radio, CheckCircle, Volume2, Info
} from 'lucide-react';
import confetti from 'canvas-confetti';

import DoctorList from './components/DoctorList';
import AppointmentTable from './components/AppointmentTable';
import PhoneCallModal from './components/PhoneCallModal';

export default function App() {
  const [doctors, setDoctors] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [isPhoneOpen, setIsPhoneOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [updatedRowId, setUpdatedRowId] = useState(null);
  const [serverOnline, setServerOnline] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  const wsSyncRef = useRef(null);

  // Fetch initial data
  const fetchData = async () => {
    try {
      const docRes = await fetch('/api/doctors');
      const aptRes = await fetch('/api/appointments');
      
      if (docRes.ok && aptRes.ok) {
        const docData = await docRes.json();
        const aptData = await aptRes.json();
        setDoctors(docData.doctors || []);
        setAppointments(aptData.appointments || []);
        setServerOnline(true);
      }
    } catch (e) {
      console.warn('Backend not responding yet or in offline mode:', e);
      setServerOnline(false);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    // Establish WebSocket connection for live dashboard sync
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.hostname || 'localhost';
    const wsUrl = `${protocol}//${host}:8000/ws/dashboard`;

    const connectSyncWs = () => {
      try {
        const ws = new WebSocket(wsUrl);
        wsSyncRef.current = ws;

        ws.onopen = () => {
          setServerOnline(true);
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'data_updated') {
              fetchData();
            } else if (data.type === 'tool_notification') {
              if (data.tool === 'book_appointment' && data.result?.success) {
                const apt = data.result.appointment;
                setUpdatedRowId(apt.id);
                triggerConfetti();
                showToast(`🎉 Appointment ${apt.id} booked with ${apt.doctor_name}!`);
                fetchData();
              } else if (data.tool === 'cancel_appointment' && data.result?.success) {
                const apt = data.result.appointment;
                setUpdatedRowId(apt.id);
                showToast(`🗑️ Appointment ${apt.id} cancelled.`);
                fetchData();
              }
            }
          } catch (e) {}
        };

        ws.onclose = () => {
          setTimeout(connectSyncWs, 3000);
        };
      } catch (e) {}
    };

    connectSyncWs();

    return () => {
      if (wsSyncRef.current) wsSyncRef.current.close();
    };
  }, []);

  const triggerConfetti = () => {
    try {
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.7 }
      });
    } catch (e) {}
  };

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleResetData = async () => {
    try {
      const res = await fetch('/api/reset-data', { method: 'POST' });
      if (res.ok) {
        showToast('✓ Demo data reset to initial state');
        fetchData();
      }
    } catch (e) {
      showToast('Reset failed');
    }
  };

  const handleManualCancel = async (apt) => {
    if (!confirm(`Cancel appointment ${apt.id} for ${apt.patient_name}?`)) return;
    try {
      const res = await fetch('/api/appointments/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patient_phone: apt.patient_phone, appointment_id: apt.id })
      });
      if (res.ok) {
        showToast(`✓ Cancelled ${apt.id}`);
        fetchData();
      }
    } catch (e) {
      showToast('Failed to cancel');
    }
  };

  // Compute live stats
  const totalOpenSlots = doctors.reduce((acc, doc) => acc + (doc.available_slots_count || 0), 0);
  const activeBookingsCount = appointments.filter(a => a.status === 'CONFIRMED').length;

  return (
    <div className="min-h-screen bg-[#080C14] text-slate-100 flex flex-col">
      {/* Clinic Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/70 backdrop-blur-xl sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          
          {/* Logo & Identity */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-cyan-500 p-0.5 shadow-lg shadow-emerald-500/20">
              <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center text-emerald-400">
                <Stethoscope className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-black tracking-tight text-white font-mono">NEXOV HEALTH</h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  VOICE AI RECEPTION
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Automated Doctor Appointment Scheduling System
              </p>
            </div>
          </div>

          {/* Engine Status Pills & Actions */}
          <div className="flex items-center flex-wrap gap-2.5">
            {/* Pipecat / Tech Stack Pills */}
            <div className="hidden lg:flex items-center gap-1.5 bg-slate-900/90 px-3 py-1.5 rounded-2xl border border-slate-800 text-[11px] font-mono text-slate-400">
              <span className="flex items-center gap-1 text-slate-300">
                <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                Pipecat 1.17
              </span>
              <span>•</span>
              <span className="text-slate-300">Silero VAD</span>
              <span>•</span>
              <span className="text-slate-300">ElevenLabs</span>
              <span>•</span>
              <span className="text-slate-300">Gemini 2.0</span>
            </div>

            {/* Server Beacon */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 text-[11px]">
              <span className={`w-2 h-2 rounded-full ${serverOnline ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              <span className="text-slate-300 font-mono">{serverOnline ? 'Backend Ready' : 'Connecting'}</span>
            </div>

            {/* Reset Data Button */}
            <button
              onClick={handleResetData}
              className="px-3 py-2 rounded-xl text-xs text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-all flex items-center gap-1.5 font-medium"
              title="Reset mock doctors & appointments"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset Seeds
            </button>

            {/* Prominent "Try Call" Voice Button */}
            <button
              onClick={() => setIsPhoneOpen(true)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-950 bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 hover:brightness-110 shadow-lg shadow-emerald-500/25 transition-all flex items-center gap-2 transform hover:scale-[1.02] active:scale-[0.98]"
            >
              <PhoneCall className="w-4 h-4 animate-ring-vibrate" />
              <span>Try Voice Call</span>
            </button>
          </div>

        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        
        {/* Quick Metrics Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="glass-panel rounded-2xl p-4 border border-slate-800">
            <span className="text-[11px] font-medium text-slate-400 font-mono">STAFF PHYSICIANS</span>
            <div className="text-2xl font-black text-white mt-1">{doctors.length || 4}</div>
            <span className="text-[10px] text-emerald-400 flex items-center gap-1 mt-0.5">
              <CheckCircle className="w-3 h-3" /> All departments active
            </span>
          </div>

          <div className="glass-panel rounded-2xl p-4 border border-slate-800">
            <span className="text-[11px] font-medium text-slate-400 font-mono">TOTAL OPEN SLOTS</span>
            <div className="text-2xl font-black text-emerald-400 mt-1">{totalOpenSlots}</div>
            <span className="text-[10px] text-slate-400 mt-0.5">Across today & tomorrow</span>
          </div>

          <div className="glass-panel rounded-2xl p-4 border border-slate-800">
            <span className="text-[11px] font-medium text-slate-400 font-mono">ACTIVE BOOKINGS</span>
            <div className="text-2xl font-black text-cyan-400 mt-1">{activeBookingsCount}</div>
            <span className="text-[10px] text-slate-400 mt-0.5">Identified via spoken phone</span>
          </div>

          <div className="glass-panel rounded-2xl p-4 border border-slate-800">
            <span className="text-[11px] font-medium text-slate-400 font-mono">VOICE PIPELINE</span>
            <div className="text-2xl font-black text-white mt-1">&lt; 280ms</div>
            <span className="text-[10px] text-emerald-400 flex items-center gap-1 mt-0.5">
              <Radio className="w-3 h-3 text-emerald-400" /> Full Duplex + Silero VAD
            </span>
          </div>
        </div>

        {/* Section 1: Doctors & Live Available Slots */}
        <DoctorList 
          doctors={doctors}
          onSlotClick={(doc, slot, date) => {
            setIsPhoneOpen(true);
          }}
        />

        {/* Section 2: Appointments Table */}
        <AppointmentTable 
          appointments={appointments}
          onCancelAppointment={handleManualCancel}
          updatedRowId={updatedRowId}
        />

        {/* Section 3: Architecture & FDE Pipeline Reference Card */}
        <div className="glass-panel rounded-3xl p-6 border border-slate-800">
          <div className="flex items-center gap-2 mb-3">
            <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
              <Layers className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-white tracking-tight">Pipecat Voice Architecture & Clinical Rules</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-300">
            <div className="bg-slate-900/60 p-3.5 rounded-2xl border border-slate-800">
              <div className="font-semibold text-white mb-1 flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
                1. Pipeline Flow
              </div>
              <p className="text-slate-400 leading-relaxed text-[11px]">
                Browser Audio &rarr; Silero VAD &rarr; ElevenLabs STT &rarr; Google Gemini LLM (with Function Calling) &rarr; ElevenLabs TTS &rarr; Caller Audio.
              </p>
            </div>

            <div className="bg-slate-900/60 p-3.5 rounded-2xl border border-slate-800">
              <div className="font-semibold text-white mb-1 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                2. Spoken Phone Identity Rule
              </div>
              <p className="text-slate-400 leading-relaxed text-[11px]">
                No logins, OTPs, or caller IDs. The caller is identified solely by their spoken phone number, read back by Clara for verbal confirmation before booking or cancelling.
              </p>
            </div>

            <div className="bg-slate-900/60 p-3.5 rounded-2xl border border-slate-800">
              <div className="font-semibold text-white mb-1 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-amber-400" />
                3. End-to-End Multiturn
              </div>
              <p className="text-slate-400 leading-relaxed text-[11px]">
                Handles availability checks, slot reservations, and cancellations in one seamless call session with real-time bidirectional dashboard reflection.
              </p>
            </div>
          </div>
        </div>

      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800/60 py-4 px-6 text-center text-xs text-slate-500 font-mono">
        NexovAI SDE Internship Assignment • Built by Niswan G • Pipecat + ElevenLabs + Gemini
      </footer>

      {/* Floating Call Screen Modal (Phone Screen) */}
      <PhoneCallModal 
        isOpen={isPhoneOpen}
        onClose={() => setIsPhoneOpen(false)}
        onDataUpdated={fetchData}
      />

      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-3 rounded-2xl bg-slate-900 border border-emerald-500/40 text-emerald-200 text-xs shadow-2xl flex items-center gap-2 animate-bounce">
          <CheckCircle className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
