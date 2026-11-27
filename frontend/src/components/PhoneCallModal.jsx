import React, { useState, useEffect, useRef } from 'react';
import { 
  Phone, PhoneOff, Mic, MicOff, Volume2, ShieldCheck, 
  CheckCircle2, Clock, User, Calendar, MessageSquare, X, 
  Sparkles, Check, ChevronRight, Activity, Radio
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
  const isSpeakingRef = useRef(false);
  const isMutedRef = useRef(false);
  const lastAgentUtteranceRef = useRef('');
  const callStateRef = useRef('ringing');

  // Sync ref with state
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  // Auto-scroll transcript smoothly
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: 'smooth'
      });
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
    stopListening();
    recognitionRef.current = null;
    window.speechSynthesis?.cancel();
    isSpeakingRef.current = false;
  };

  const startListening = () => {
    if (isMutedRef.current || isSpeakingRef.current || callStateRef.current !== 'connected') {
      return;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.start();
      } catch (e) {
        // Recognition already started or error
      }
    }
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
    }
  };

  const startCallSession = () => {
    setCallState('ringing');
    callStateRef.current = 'ringing';
    setDuration(0);
    setTranscripts([]);
    setLastConfirmation(null);
    sounds.startRinging();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.hostname || 'localhost';
    const wsUrl = `${protocol}//${host}:8000/ws/call`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleServerMessage(msg);
      } catch (e) {
        console.error('Error parsing WS message:', e);
      }
    };

    ws.onclose = () => {
      console.log('[Phone] Call session ended.');
    };
  };

  const handleServerMessage = (msg) => {
    if (msg.type === 'call_state') {
      if (msg.state === 'connected') {
        sounds.stopRinging();
        sounds.playConnectChime();
        setCallState('connected');
        callStateRef.current = 'connected';
        
        timerRef.current = setInterval(() => {
          setDuration(prev => prev + 1);
        }, 1000);

        initSpeechRecognition();
      } else if (msg.state === 'ended') {
        endCall();
      }
    } else if (msg.type === 'transcript') {
      setTranscripts(prev => [...prev, {
        speaker: msg.speaker,
        text: msg.text,
        timestamp: msg.timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }]);

      if (msg.speaker === 'agent') {
        lastAgentUtteranceRef.current = msg.text;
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
        specialty: msg.appointment.specialty,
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
        specialty: msg.appointment.specialty,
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
    if (!SpeechRecognition) return;

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onresult = (event) => {
        // Discard any audio picked up while Clara is speaking or user is muted
        if (isSpeakingRef.current || isMutedRef.current) {
          console.log('[Phone] Suppressed microphone input during agent speech or mute');
          return;
        }

        const lastResult = event.results[event.results.length - 1];
        if (lastResult.isFinal) {
          const spokenText = lastResult[0].transcript.trim();
          if (!spokenText) return;

          // Acoustic echo filter: ignore if the transcription matches Clara's own utterance
          const lowerSpoken = spokenText.toLowerCase();
          const lowerAgent = (lastAgentUtteranceRef.current || '').toLowerCase();
          if (lowerAgent && lowerAgent.includes(lowerSpoken) && lowerSpoken.length > 8) {
            console.log('[Phone] Suppressed acoustic echo matching agent utterance:', spokenText);
            return;
          }

          sendUtterance(spokenText);
        }
      };

      recognition.onend = () => {
        // Auto-restart recognition only if call is connected, not speaking, and not muted
        if (callStateRef.current === 'connected' && !isSpeakingRef.current && !isMutedRef.current) {
          try { recognition.start(); } catch (e) {}
        }
      };

      recognitionRef.current = recognition;
      startListening();
    } catch (e) {
      console.warn('SpeechRecognition initialization error:', e);
    }
  };

  const sendUtterance = (text) => {
    if (!text || !text.trim()) return;
    sounds.playClick();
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

    // MUTE/STOP microphone while Clara speaks to avoid audio echo loop
    stopListening();
    isSpeakingRef.current = true;
    setIsSpeaking(true);

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.05;
    utterance.pitch = 1.0;
    
    const voices = window.speechSynthesis.getVoices();
    const naturalVoice = voices.find(v => 
      v.name.includes('Samantha') || 
      v.name.includes('Natural') || 
      v.name.includes('Jenny') || 
      (v.lang === 'en-US' && v.name.includes('Female'))
    );
    if (naturalVoice) utterance.voice = naturalVoice;

    const onFinish = () => {
      // Allow 700ms cooldown for laptop speaker acoustics and room reverb to dissipate completely
      setTimeout(() => {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        startListening();
      }, 700);
    };

    utterance.onend = onFinish;
    utterance.onerror = onFinish;
    window.speechSynthesis.speak(utterance);
  };

  const playAudioBase64 = (b64) => {
    try {
      stopListening();
      isSpeakingRef.current = true;
      setIsSpeaking(true);

      const audio = new Audio("data:audio/mp3;base64," + b64);
      const onFinish = () => {
        setTimeout(() => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          startListening();
        }, 700);
      };

      audio.onended = onFinish;
      audio.onerror = onFinish;
      audio.play();
    } catch (e) {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      startListening();
    }
  };

  const toggleMute = () => {
    sounds.playClick();
    const next = !isMuted;
    setIsMuted(next);
    isMutedRef.current = next;
    if (next) {
      stopListening();
    } else {
      if (!isSpeakingRef.current) {
        startListening();
      }
    }
  };

  const endCall = () => {
    sounds.playEndCall();
    setCallState('ended');
    cleanupCall();
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  const formatTimer = (secs) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-xl animate-fadeIn">
      
      {/* Smartphone Chassis (Matte Titanium Bezel) */}
      <div className="relative w-full max-w-[390px] h-[780px] max-h-[94vh] rounded-[52px] phone-titanium flex flex-col justify-between overflow-hidden">
        
        {/* Specular Inner Glare Line */}
        <div className="absolute inset-x-8 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent pointer-events-none z-30" />

        {/* Dynamic Island Header */}
        <div className="pt-3.5 px-6 flex flex-col items-center relative z-20">
          
          {/* Dynamic Island Capsule */}
          <div className={`dynamic-island rounded-full px-4 py-2 flex items-center gap-3 transition-all duration-300 ${
            lastConfirmation 
              ? 'w-72 bg-emerald-950/90 border border-emerald-500/40'
              : isSpeaking 
                ? 'w-64 border border-emerald-500/30' 
                : 'w-48'
          }`}>
            
            {/* Status indicator inside Dynamic Island */}
            {callState === 'ringing' && (
              <div className="flex items-center gap-2 text-[11px] text-amber-300 font-mono w-full justify-center">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                <span>Calling Care Line...</span>
              </div>
            )}

            {callState === 'connected' && !lastConfirmation && (
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${
                    isSpeaking 
                      ? 'bg-cyan-400 animate-pulse' 
                      : isMuted 
                        ? 'bg-amber-400' 
                        : 'bg-emerald-400'
                  }`} />
                  <span className="text-[11px] font-mono text-zinc-300 font-medium">
                    {isSpeaking ? 'Clara Speaking' : isMuted ? 'Mic Muted' : 'Listening...'}
                  </span>
                </div>
                
                {/* Micro Animated Waveform inside island */}
                <div className="flex items-center gap-0.5 h-3">
                  {[8, 14, 18, 12, 16, 9].map((h, i) => (
                    <div 
                      key={i}
                      className={`w-0.5 rounded-full transition-all duration-150 ${isSpeaking ? 'bg-cyan-400' : 'bg-emerald-400'}`}
                      style={{ 
                        height: isSpeaking ? `${Math.max(4, Math.random() * h)}px` : '3px' 
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            {lastConfirmation && (
              <div className="flex items-center justify-center gap-1.5 w-full text-[11px] font-mono text-emerald-300">
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>{lastConfirmation.id} • Confirmed</span>
              </div>
            )}
          </div>

          {/* Close Window Icon Button */}
          <button 
            onClick={endCall}
            className="absolute right-5 top-4 p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Telephony Header & Clara Identity */}
        <div className="pt-2 pb-3 px-6 text-center">
          <div className="relative inline-block my-1.5">
            <div className={`w-16 h-16 rounded-full p-0.5 bg-gradient-to-tr from-emerald-500 via-teal-400 to-cyan-500 ${isSpeaking ? 'ring-4 ring-emerald-500/20' : ''}`}>
              <img 
                src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=256&h=256" 
                alt="Clara" 
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = "https://ui-avatars.com/api/?name=Clara+AI&background=10B981&color=fff&bold=true";
                }}
                className="w-full h-full rounded-full object-cover"
              />
            </div>
            {isSpeaking && (
              <span className="absolute -bottom-1 -right-1 p-1 bg-emerald-500 text-black rounded-full shadow-lg">
                <Volume2 className="w-3 h-3" />
              </span>
            )}
          </div>

          <h3 className="text-base font-bold text-white tracking-tight">Clara</h3>
          <p className="text-[11px] text-zinc-400 font-medium">Nexov Clinical Dispatcher</p>
          
          <div className="mt-1 flex items-center justify-center gap-1.5 text-[11px] font-mono text-emerald-400">
            <Clock className="w-3 h-3" />
            <span>{formatTimer(duration)}</span>
          </div>

          {/* Fluid Siri-Style Audio Visualizer Bar */}
          {callState === 'connected' && (
            <div className="flex items-center justify-center gap-1 mt-2.5 h-6">
              {[20, 45, 65, 80, 50, 90, 70, 85, 40, 60, 35].map((h, i) => (
                <div 
                  key={i} 
                  className="w-1 rounded-full bg-gradient-to-t from-emerald-500 to-teal-300 transition-all duration-150"
                  style={{ 
                    height: isSpeaking ? `${Math.max(6, Math.random() * (h / 3.5))}px` : '4px',
                    opacity: isSpeaking ? 0.9 : 0.25
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Live Conversation Chat & Digital Passes (Inside Phone) */}
        <div 
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-4 py-2 space-y-3 text-xs border-y border-white/[0.06] my-1 scroll-smooth"
        >
          {transcripts.map((t, idx) => (
            <div 
              key={idx}
              className={`flex flex-col ${t.speaker === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div 
                className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 leading-relaxed text-[12px] shadow-sm ${
                  t.speaker === 'user'
                    ? 'bg-emerald-600 text-white rounded-br-none'
                    : 'bg-[#151c2a] text-zinc-200 border border-white/[0.08] rounded-bl-none'
                }`}
              >
                {t.text}
              </div>
              <span className="text-[9px] text-zinc-500 mt-1 px-1 font-mono">
                {t.timestamp}
              </span>
            </div>
          ))}

          {/* Apple Wallet Style Clinical Pass Card */}
          {lastConfirmation && (
            <div className="rounded-2xl p-4 bg-gradient-to-br from-[#101e25] via-[#0c181f] to-[#071015] border border-emerald-500/40 text-xs shadow-2xl animate-fadeIn relative overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-2.5">
                <div className="flex items-center gap-1.5 text-emerald-400 font-semibold text-[11px] font-mono tracking-wider">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  CONFIRMED CLINIC PASS
                </div>
                <span className="text-[10px] font-mono text-zinc-400">
                  {lastConfirmation.id}
                </span>
              </div>

              <div className="space-y-1 text-[11px]">
                <div className="text-white font-bold text-sm">
                  {lastConfirmation.doctor}
                </div>
                <div className="text-emerald-400 font-medium">
                  {lastConfirmation.specialty}
                </div>
                <div className="text-zinc-300 pt-1 flex items-center justify-between">
                  <span>{lastConfirmation.date}</span>
                  <span className="font-semibold text-white">{lastConfirmation.slot}</span>
                </div>
              </div>

              {/* Verified Phone Badge */}
              <div className="mt-3 pt-2 border-t border-dashed border-white/10 flex items-center justify-between text-[10px] font-mono text-zinc-400">
                <span className="flex items-center gap-1 text-emerald-300">
                  <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  {lastConfirmation.phone}
                </span>
                <span className="text-[9px] text-zinc-500">VOICE-VERIFIED</span>
              </div>
            </div>
          )}
        </div>

        {/* Live Mic & Audio State Indicator */}
        {callState === 'connected' && (
          <div className="px-5 py-1 flex items-center justify-between text-[10.5px] font-mono">
            {isSpeaking ? (
              <span className="flex items-center gap-1.5 text-cyan-300">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                Clara speaking (mic paused)
              </span>
            ) : isMuted ? (
              <span className="flex items-center gap-1.5 text-amber-400">
                <MicOff className="w-3 h-3 text-amber-400" />
                Mic muted (tap mic to unmute)
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                Mic listening • Speak or tap
              </span>
            )}
            <button 
              type="button"
              onClick={toggleMute}
              className="text-zinc-500 hover:text-zinc-300 underline text-[10px]"
            >
              {isMuted ? 'Unmute' : 'Mute'}
            </button>
          </div>
        )}

        {/* Minimal Tactile Action Chips */}
        {callState === 'connected' && (
          <div className="px-4 py-1.5 flex flex-wrap gap-1.5">
            {[
              { label: "Check Dr. Patel slots", text: "Can you check Dr. Sarah Patel's available slots?" },
              { label: "Book 10:30 AM (9876543210)", text: "Please book the 10:30 AM slot. My phone number is 9876543210." },
              { label: "Confirm phone number", text: "Yes, that is my correct phone number." },
              { label: "Cancel for 9876543210", text: "I need to cancel my appointment for 9876543210." }
            ].map((chip, idx) => (
              <button
                key={idx}
                onClick={() => sendUtterance(chip.text)}
                className="text-[11px] px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-emerald-500/20 text-zinc-300 hover:text-emerald-300 border border-white/[0.08] transition-all font-medium"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {/* Text Input Fallback Bar */}
        {callState === 'connected' && (
          <form 
            onSubmit={(e) => { e.preventDefault(); sendUtterance(textInput); }}
            className="px-4 pt-1 pb-2 flex items-center gap-2"
          >
            <input 
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Speak or message Clara..."
              className="flex-1 bg-[#121824] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
            />
            <button
              type="submit"
              className="p-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-semibold transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* Physical Call Bottom Controls */}
        <div className="px-8 pt-2 pb-6 flex items-center justify-around border-t border-white/[0.06] bg-[#070b13]/80">
          
          {/* Mute Button */}
          <button 
            onClick={toggleMute}
            className={`p-3.5 rounded-full border transition-all ${
              isMuted 
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300' 
                : 'bg-white/[0.06] border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/10'
            }`}
            title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {/* End Call Button */}
          <button 
            onClick={endCall}
            className="p-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-xl shadow-rose-600/30 transition-transform active:scale-95"
            title="End Call"
          >
            <PhoneOff className="w-6 h-6" />
          </button>

          {/* Direct Verbal Confirm */}
          <button 
            onClick={() => sendUtterance("Yes, that is my correct phone number.")}
            className="p-3.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-zinc-300 hover:text-emerald-400 hover:bg-white/10 transition-all"
            title="Confirm Phone Number"
          >
            <ShieldCheck className="w-5 h-5" />
          </button>

        </div>

      </div>
    </div>
  );
}
