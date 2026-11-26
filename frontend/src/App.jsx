import React, { useState, useEffect, useRef } from 'react';
import { 
  PhoneCall, RefreshCw, Stethoscope, CheckCircle2, 
  Sparkles, Search, UserCheck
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

  // Fetch live clinic schedule and appointments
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
      console.warn('Backend connection pending:', e);
      setServerOnline(false);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    // Live WebSocket connection for instant synchronization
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
                showToast(`Appointment ${apt.id} confirmed with ${apt.doctor_name}`);
                fetchData();
              } else if (data.tool === 'cancel_appointment' && data.result?.success) {
                const apt = data.result.appointment;
                setUpdatedRowId(apt.id);
                showToast(`Appointment ${apt.id} cancelled & slot released`);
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
        particleCount: 75,
        spread: 60,
        origin: { y: 0.65 }
      });
    } catch (e) {}
  };

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleResetData = async () => {
    try {
      const res = await fetch('/api/reset-data', { method: 'POST' });
      if (res.ok) {
        showToast('Schedule reset to default state');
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
        showToast(`Cancelled ${apt.id}`);
        fetchData();
      }
    } catch (e) {
      showToast('Failed to cancel');
    }
  };

  return (
    <div className="min-h-screen bg-[#070A11] text-slate-100 flex flex-col font-sans">
      
      {/* Enterprise Clinic Header */}
      <header className="border-b border-slate-800/80 bg-[#090E1A]/80 backdrop-blur-xl sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          
          {/* Brand & Identity */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 p-0.5 shadow-md shadow-emerald-500/20">
              <div className="w-full h-full bg-[#090E1A] rounded-[10px] flex items-center justify-center text-emerald-400">
                <Stethoscope className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-white font-mono">NEXOV HEALTH</span>
                <span className="text-[11px] text-slate-400 font-normal hidden sm:inline">• Clinical Dispatch Console</span>
              </div>
            </div>
          </div>

          {/* Header Controls & Live Assistant Trigger */}
          <div className="flex items-center gap-3">
            
            {/* Live Operational Status */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-xs">
              <span className={`w-2 h-2 rounded-full ${serverOnline ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              <span className="text-slate-300 font-medium">{serverOnline ? 'Clara AI Online' : 'Connecting'}</span>
            </div>

            {/* Reset Schedule */}
            <button
              onClick={handleResetData}
              className="p-2 rounded-xl text-slate-400 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors"
              title="Reset clinic schedule and mock appointments"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            {/* Prominent Primary Call Action */}
            <button
              onClick={() => setIsPhoneOpen(true)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 shadow-md shadow-emerald-500/20 transition-all flex items-center gap-2 transform active:scale-95"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>Call Assistant</span>
            </button>

          </div>

        </div>
      </header>

      {/* Main Content Sections */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        
        {/* Section 1: Physicians & Available Consultation Slots */}
        <DoctorList 
          doctors={doctors}
          onSlotClick={(doc, slot, date) => {
            setIsPhoneOpen(true);
          }}
        />

        {/* Section 2: Live Appointments Registry */}
        <AppointmentTable 
          appointments={appointments}
          onCancelAppointment={handleManualCancel}
          updatedRowId={updatedRowId}
        />

      </main>

      {/* Minimalist Healthcare Enterprise Footer */}
      <footer className="border-t border-slate-800/60 py-4 px-6 text-center text-xs text-slate-500 font-mono">
        © 2026 Nexov Health Inc. • Voice Appointment Automation System
      </footer>

      {/* Floating Smartphone Call Interface Modal */}
      <PhoneCallModal 
        isOpen={isPhoneOpen}
        onClose={() => setIsPhoneOpen(false)}
        onDataUpdated={fetchData}
      />

      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 border border-emerald-500/40 text-emerald-200 text-xs shadow-2xl flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
