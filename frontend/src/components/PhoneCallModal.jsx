import React, { useState, useEffect, useRef } from 'react';
import { 
  Phone, PhoneOff, Mic, MicOff, Volume2, ShieldCheck, 
  Sparkles, CheckCircle2, Clock, User, Calendar, MessageSquare, AlertCircle, X
} from 'lucide-react';
import { sounds } from '../utils/audio';

export default function PhoneCallModal({ isOpen, onClose, onDataUpdated }) {
  const [callState, setCallState] = useState('ringing'); // 'ringing' | 'connected' | 'ended'
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [transcripts, setTranscripts] = useState([]);
  const [lastConfirmation, setLastConfirmation] = useState(null);
  const [textInput, setTextInput] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);

  const wsRef = useRef(null);
  const recognitionRef = useRef(null);
  const timerRef = useRef(null);
  const scrollRef = useRef(null);

  // Auto-scroll transcript
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcripts, lastConfirmation]);

  // Handle call lifecycle
  useEffect(() => {
    if (!isOpen) {
      cleanupCall();
      return;
    }

    startCallSession();

    return () => cleanupCall();
  }, [isOpen]);

  const cleanupCall = () => {
    sounds.stopRinging();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'hangup' }));
        wsRef.current.close();
      } catch (e) {}
      wsRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
      recognitionRef.current = null;
    }
    window.speechSynthesis?.cancel();
  };

  const startCallSession = () => {
    setCallState('ringing');
    setDuration(0);
    setTranscripts([]);
    setLastConfirmation(null);
    sounds.startRinging();

    // Connect to WebSocket
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.hostname || 'localhost';
    const wsUrl = `${protocol}//${host}:8000/ws/call`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('[Phone] Call WebSocket connected.');
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleServerMessage(msg);
      } catch (e) {
        console.error('Error parsing WS message:', e);
      }
    };

    ws.onclose = () => {
      console.log('[Phone] Call WebSocket closed.');
    };

    ws.onerror = (err) => {
      console.error('[Phone] Call WS Error:', err);
    };
  };

  const handleServerMessage = (msg) => {
    if (msg.type === 'call_state') {
      if (msg.state === 'connected') {
        sounds.stopRinging();
        sounds.playConnectChime();
        setCallState('connected');
        
        // Start duration timer
        timerRef.current = setInterval(() => {
          setDuration(prev => prev + 1);
        }, 1000);

        // Start Speech Recognition if available
        initSpeechRecognition();
      } else if (msg.state === 'ended') {
        endCall();
      }
    } else if (msg.type === 'transcript') {
      setTranscripts(prev => [...prev, {
        speaker: msg.speaker,
        text: msg.text,
        timestamp: msg.timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      }]);

      if (msg.speaker === 'agent') {
        setIsSpeaking(true);
        // Play audio if provided or use browser speech synthesis
        if (msg.audio_b64) {
          playAudioBase64(msg.audio_b64);
        } else {
          speakWithBrowser(msg.text);
        }
      }
    } else if (msg.type === 'booking_confirmed') {
      setLastConfirmation({
        type: 'booking',
        title: 'Appointment Confirmed',
        doctor: msg.appointment.doctor_name,
        date: msg.appointment.appointment_date,
        slot: msg.appointment.time_slot,
        phone: msg.appointment.patient_phone,
        id: msg.appointment.id
      });
      if (onDataUpdated) onDataUpdated();
    } else if (msg.type === 'cancellation_confirmed') {
      setLastConfirmation({
        type: 'cancellation',
        title: 'Appointment Cancelled',
        doctor: msg.appointment.doctor_name,
        date: msg.appointment.appointment_date,
        slot: msg.appointment.time_slot,
        phone: msg.appointment.patient_phone,
        id: msg.appointment.id
      });
      if (onDataUpdated) onDataUpdated();
    }
  };

  const initSpeechRecognition = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn('Web Speech API not supported in this browser.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onresult = (event) => {
        const lastResult = event.results[event.results.length - 1];
        if (lastResult.isFinal) {
          const spokenText = lastResult[0].transcript.trim();
          if (spokenText && !isMuted) {
            sendUtterance(spokenText);
          }
        }
      };

      recognition.onerror = (e) => {
        console.warn('Speech recognition error:', e.error);
      };

      recognition.onend = () => {
        // Auto restart if call is still active
        if (callState === 'connected' && recognitionRef.current) {
          try { recognition.start(); } catch (e) {}
        }
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch (e) {
      console.warn('Failed to start speech recognition:', e);
    }
  };

  const sendUtterance = (text) => {
    if (!text.trim()) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'speech_utterance',
        text: text.trim()
      }));
    }
    setTextInput('');
  };

  const speakWithBrowser = (text) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.05;
    utterance.pitch = 1.0;
    
    // Pick natural voice if available
    const voices = window.speechSynthesis.getVoices();
    const friendlyVoice = voices.find(v => v.name.includes('Samantha') || v.name.includes('Google UK English Female') || v.name.includes('Natural') || v.name.includes('Jenny') || v.lang === 'en-US');
    if (friendlyVoice) utterance.voice = friendlyVoice;

    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  };

  const playAudioBase64 = (b64) => {
    try {
      const audio = new Audio("data:audio/mp3;base64," + b64);
      audio.onended = () => setIsSpeaking(false);
      audio.onerror = () => setIsSpeaking(false);
      audio.play();
    } catch (e) {
      setIsSpeaking(false);
    }
  };

  const endCall = () => {
    sounds.playEndCall();
    setCallState('ended');
    cleanupCall();
    setTimeout(() => {
      onClose();
    }, 1800);
  };

  const toggleMute = () => {
    setIsMuted(!isMuted);
  };

  const formatTimer = (secs) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      {/* Smartphone Shell */}
      <div className="relative w-full max-w-[420px] h-[780px] max-h-[92vh] rounded-[48px] p-4 glass-phone flex flex-col justify-between overflow-hidden shadow-2xl border border-emerald-500/30">
        
        {/* Phone Speaker Notch & Camera */}
        <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center space-x-2 z-20">
          <div className="w-16 h-4 bg-slate-900 rounded-full flex items-center justify-center border border-slate-700/50">
            <div className="w-3 h-3 bg-slate-950 rounded-full border border-slate-800" />
          </div>
        </div>

        {/* Top Header / Caller Info */}
        <div className="pt-8 pb-3 px-3 text-center border-b border-slate-800/80">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span className="flex items-center gap-1 font-mono">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              Nexov Health Voice Link
            </span>
            <button 
              onClick={onClose}
              className="p-1 rounded-full hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative inline-block my-2">
            <div className={`w-20 h-20 mx-auto rounded-full p-1 bg-gradient-to-tr from-emerald-500 via-teal-400 to-cyan-500 ${isSpeaking ? 'animate-pulse' : ''}`}>
              <div className="w-full h-full rounded-full bg-slate-900 flex items-center justify-center overflow-hidden">
                <img 
                  src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=256&h=256" 
                  alt="Clara AI Receptionist" 
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = "https://ui-avatars.com/api/?name=Clara+AI&background=10B981&color=fff&bold=true";
                  }}
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
            {isSpeaking && (
              <span className="absolute bottom-0 right-0 p-1 bg-emerald-500 text-slate-950 rounded-full shadow-lg">
                <Volume2 className="w-3.5 h-3.5" />
              </span>
            )}
          </div>

          <h3 className="text-lg font-bold text-white tracking-tight">Clara • AI Doctor Receptionist</h3>
          <p className="text-xs text-emerald-400 font-medium">Nexov Health Clinic Inbound Line</p>

          <div className="mt-2 flex items-center justify-center gap-2">
            {callState === 'ringing' && (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono flex items-center gap-1 animate-pulse">
                <Phone className="w-3 h-3 animate-ring-vibrate" />
                Connecting & Ringing...
              </span>
            )}
            {callState === 'connected' && (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {formatTimer(duration)}
              </span>
            )}
            {callState === 'ended' && (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-red-500/20 text-red-300 font-mono">
                Call Ended
              </span>
            )}
          </div>

          {/* Live Audio Waveform Animation */}
          {callState === 'connected' && (
            <div className="flex items-center justify-center gap-1 mt-3 h-8">
              {[40, 75, 90, 60, 100, 70, 85, 50, 95, 65, 80, 45].map((h, i) => (
                <div 
                  key={i} 
                  className={`w-1 rounded-full bg-gradient-to-t from-emerald-500 to-cyan-400 transition-all duration-150 ${
                    isSpeaking 
                      ? 'animate-pulse' 
                      : 'opacity-40'
                  }`}
                  style={{ 
                    height: isSpeaking ? `${Math.max(12, Math.random() * h)}px` : '6px',
                    animationDelay: `${i * 70}ms`
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Live Conversation Transcript Stream (Inside Phone) */}
        <div 
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-3 py-3 space-y-3.5 text-xs border-y border-slate-800/60 my-2"
        >
          {transcripts.length === 0 && callState === 'connected' && (
            <div className="text-center text-slate-500 py-6">
              <MessageSquare className="w-6 h-6 mx-auto mb-1 text-slate-600" />
              <p>Clara is connecting your voice line...</p>
            </div>
          )}

          {transcripts.map((t, idx) => (
            <div 
              key={idx}
              className={`flex flex-col ${t.speaker === 'user' ? 'items-end' : 'items-start'}`}
            >
              <span className="text-[10px] text-slate-400 mb-0.5 px-1">
                {t.speaker === 'agent' ? 'Clara • Care Dispatcher' : 'You'} <span className="opacity-60 text-[9px]">• {t.timestamp}</span>
              </span>
              <div 
                className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                  t.speaker === 'user'
                    ? 'bg-emerald-600 text-white rounded-br-none shadow-md'
                    : 'bg-slate-800/90 text-slate-200 border border-slate-700/80 rounded-bl-none'
                }`}
              >
                {t.text}
              </div>
            </div>
          ))}

          {/* In-Phone Confirmation Card (Bonus Feature) */}
          {lastConfirmation && (
            <div className={`p-3 rounded-2xl border text-xs shadow-xl animate-fadeIn ${
              lastConfirmation.type === 'booking'
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
            }`}>
              <div className="flex items-center gap-2 font-semibold text-sm mb-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                {lastConfirmation.title}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] mt-2 opacity-90">
                <div>Doctor: <span className="font-semibold text-white">{lastConfirmation.doctor}</span></div>
                <div>Slot: <span className="font-semibold text-white">{lastConfirmation.slot}</span></div>
                <div>Date: <span className="font-semibold text-white">{lastConfirmation.date}</span></div>
                <div>Phone: <span className="font-mono text-emerald-300 font-bold">{lastConfirmation.phone}</span></div>
              </div>
              <div className="mt-2 text-[10px] font-mono text-slate-400 border-t border-white/10 pt-1">
                Ref: {lastConfirmation.id} • Verified via Voice Phone
              </div>
            </div>
          )}
        </div>

        {/* Spoken Action Quick Chips */}
        {callState === 'connected' && (
          <div className="flex flex-wrap gap-1.5 py-1">
            {[
              { label: "Check Dr. Patel slots", text: "Can you check if Dr. Sarah Patel has open slots?" },
              { label: "Book 10:30 AM (9876543210)", text: "Please book the 10:30 AM slot. My phone number is 9876543210." },
              { label: "Confirm: Yes, correct", text: "Yes, that is my correct phone number." },
              { label: "Cancel for 9876543210", text: "I need to cancel my appointment for 9876543210." }
            ].map((chip, idx) => (
              <button
                key={idx}
                onClick={() => sendUtterance(chip.text)}
                className="text-[11px] px-2.5 py-1 rounded-full bg-slate-800/90 hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-300 border border-slate-700/60 transition-all font-medium"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {/* Spoken Text Fallback Input */}
        {callState === 'connected' && (
          <form 
            onSubmit={(e) => { e.preventDefault(); sendUtterance(textInput); }}
            className="flex items-center gap-1.5 mt-2 mb-3"
          >
            <input 
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Speak or type to Clara..."
              className="flex-1 bg-slate-900/90 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        {/* Bottom Phone Dial Controls */}
        <div className="pt-2 pb-4 flex items-center justify-around border-t border-slate-800/80">
          <button 
            onClick={toggleMute}
            className={`p-3.5 rounded-full border transition-all ${
              isMuted 
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300' 
                : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
            title={isMuted ? "Unmute Mic" : "Mute Mic"}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {/* End Call Button */}
          <button 
            onClick={endCall}
            className="p-4 rounded-full bg-red-600 hover:bg-red-500 text-white shadow-lg hover:shadow-red-500/50 transition-all transform hover:scale-105 active:scale-95"
            title="End Call"
          >
            <PhoneOff className="w-6 h-6" />
          </button>

          <button 
            onClick={() => sendUtterance("Yes, that is my correct phone number.")}
            className="p-3.5 rounded-full bg-slate-800/80 border border-slate-700 text-slate-300 hover:text-emerald-400 hover:bg-slate-700 transition-all"
            title="Confirm Phone Out Loud"
          >
            <ShieldCheck className="w-5 h-5" />
          </button>
        </div>

      </div>
    </div>
  );
}
