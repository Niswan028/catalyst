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
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [micMode, setMicMode] = useState('tap'); // 'tap' | 'auto'
  const [language, setLanguage] = useState('en-IN'); // 'en-IN' | 'en-US'
  const [availableVoices, setAvailableVoices] = useState([]);
  const [selectedVoiceName, setSelectedVoiceName] = useState('');

  const wsRef = useRef(null);
  const recognitionRef = useRef(null);
  const timerRef = useRef(null);
  const scrollRef = useRef(null);
  const isSpeakingRef = useRef(false);
  const isMutedRef = useRef(false);
  const isListeningRef = useRef(false);
  const liveTranscriptRef = useRef('');
  const micModeRef = useRef('tap');
  const languageRef = useRef('en-IN');
  const selectedVoiceNameRef = useRef('');
  const silenceTimerRef = useRef(null);
  const lastAgentUtteranceRef = useRef('');
  const callStateRef = useRef('ringing');

  // Load and filter English voices properly across browsers
  useEffect(() => {
    const loadVoices = () => {
      if (!('speechSynthesis' in window)) return;
      const all = window.speechSynthesis.getVoices();
      if (!all || all.length === 0) return;

      // Filter exclusively English voices so no non-English/regional phonetic voice is ever used
      const englishVoices = all.filter(v => 
        v.lang && (v.lang.startsWith('en') || v.lang.startsWith('EN'))
      );
      const voiceList = englishVoices.length > 0 ? englishVoices : all;
      setAvailableVoices(voiceList);

      // Pick the best natural English female voice
      if (!selectedVoiceNameRef.current) {
        const preferred = voiceList.find(v => 
          v.name.includes('Natural') || 
          v.name.includes('Google US English') ||
          v.name.includes('Google UK English Female') ||
          v.name.includes('Jenny') || 
          v.name.includes('Zira') || 
          v.name.includes('Samantha') || 
          v.name.includes('Heera') ||
          v.name.includes('Neerja')
        ) || voiceList.find(v => v.lang === 'en-US') || voiceList[0];

        if (preferred) {
          setSelectedVoiceName(preferred.name);
          selectedVoiceNameRef.current = preferred.name;
        }
      }
    };

    loadVoices();
    if (window.speechSynthesis && window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
    return () => {
      if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  // Sync refs with states
  useEffect(() => { isMutedRef.current = isMuted; }, [isMuted]);
  useEffect(() => { callStateRef.current = callState; }, [callState]);
  useEffect(() => { micModeRef.current = micMode; }, [micMode]);
  useEffect(() => { languageRef.current = language; }, [language]);
  useEffect(() => { isListeningRef.current = isListening; }, [isListening]);
  useEffect(() => { selectedVoiceNameRef.current = selectedVoiceName; }, [selectedVoiceName]);

  // Auto-scroll transcript smoothly
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [transcripts, lastConfirmation, liveTranscript]);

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
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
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
    setIsListening(false);
    setLiveTranscript('');
  };

  const startListening = () => {
    if (isMutedRef.current || isSpeakingRef.current || callStateRef.current !== 'connected') {
      return;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch (e) {
        // Recognition already active
      }
    }
  };

  const stopListening = () => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
    }
    setIsListening(false);
  };

  const startCallSession = () => {
    setCallState('ringing');
    callStateRef.current = 'ringing';
    setDuration(0);
    setTranscripts([]);
    setLastConfirmation(null);
    setLiveTranscript('');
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
        // Kill any pending user utterance or live text while Clara speaks
        setLiveTranscript('');
        liveTranscriptRef.current = '';
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);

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
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (e) {}
      }

      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true; // Enables live text preview!
      recognition.lang = languageRef.current || 'en-IN';

      recognition.onresult = (event) => {
        // Discard any audio picked up while Clara is speaking or user is muted
        if (isSpeakingRef.current || isMutedRef.current) {
          return;
        }

        let interim = '';
        let final = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            final += event.results[i][0].transcript;
          } else {
            interim += event.results[i][0].transcript;
          }
        }

        const currentSpoken = (final || interim).trim();
        if (currentSpoken) {
          // Acoustic echo filter: ignore if the transcription matches Clara's own utterance
          const lowerSpoken = currentSpoken.toLowerCase();
          const lowerAgent = (lastAgentUtteranceRef.current || '').toLowerCase();
          if (lowerAgent && lowerAgent.includes(lowerSpoken) && lowerSpoken.length > 8) {
            return;
          }

          setLiveTranscript(currentSpoken);
          liveTranscriptRef.current = currentSpoken;
        }

        // In AUTO mode: wait for 1500ms of silence before sending, so user isn't cut off mid-thought!
        if (micModeRef.current === 'auto' && final.trim()) {
          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = setTimeout(() => {
            if (liveTranscriptRef.current && !isSpeakingRef.current) {
              sendUtterance(liveTranscriptRef.current);
              setLiveTranscript('');
              liveTranscriptRef.current = '';
            }
          }, 1500);
        }
      };

      recognition.onend = () => {
        // In auto mode: restart only if connected, not speaking, and not muted
        if (micModeRef.current === 'auto' && callStateRef.current === 'connected' && !isSpeakingRef.current && !isMutedRef.current) {
          try { recognition.start(); } catch (e) {}
        } else {
          setIsListening(false);
        }
      };

      recognitionRef.current = recognition;
      
      // If auto mode, start immediately; if tap mode, wait for user tap
      if (micModeRef.current === 'auto') {
        startListening();
      }
    } catch (e) {
      console.warn('SpeechRecognition initialization error:', e);
    }
  };

  const handleMicToggle = () => {
    sounds.playClick();
    if (isSpeaking) return;

    if (isListening) {
      // User tapped while listening -> Send whatever has been transcribed!
      stopListening();
      if (liveTranscript.trim()) {
        sendUtterance(liveTranscript.trim());
        setLiveTranscript('');
        liveTranscriptRef.current = '';
      }
    } else {
      // User tapped to speak -> Start listening
      setLiveTranscript('');
      liveTranscriptRef.current = '';
      startListening();
    }
  };

  const switchLanguage = (newLang) => {
    sounds.playClick();
    setLanguage(newLang);
    languageRef.current = newLang;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.lang = newLang;
      } catch (e) {}
    }
  };

  const switchMicMode = (newMode) => {
    sounds.playClick();
    setMicMode(newMode);
    micModeRef.current = newMode;
    if (newMode === 'auto') {
      startListening();
    } else {
      stopListening();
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
    setLiveTranscript('');
    liveTranscriptRef.current = '';
  };

  const cleanTextForSpeech = (raw) => {
    if (!raw) return '';
    let t = raw;
    // Replace Dr. or Dr with Doctor so speech engine never says "Drive"
    t = t.replace(/\bDr\.\s*/gi, 'Doctor ');
    t = t.replace(/\bDr\s+/gi, 'Doctor ');
    // Strip leading zero in times (01:30 PM -> 1:30 PM, 09:00 AM -> 9:00 AM)
    t = t.replace(/\b0(\d:\d{2}\s*(?:AM|PM|am|pm)?)\b/gi, '$1');
    // Clean ISO dates if any (2026-11-27 -> today)
    t = t.replace(/\b\d{4}-11-27\b/g, 'today');
    t = t.replace(/\b\d{4}-11-28\b/g, 'tomorrow');
    // Clean APT- references (APT-1001 -> appointment reference 1 0 0 1)
    t = t.replace(/\bAPT-(\d+)\b/gi, (_, id) => `appointment reference ${id.split('').join(' ')}`);
    return t;
  };

  const speakWithBrowser = (text) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();

    // MUTE/STOP microphone while Clara speaks to avoid audio echo loop
    stopListening();
    isSpeakingRef.current = true;
    setIsSpeaking(true);

    const spokenText = cleanTextForSpeech(text);
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.lang = 'en-US'; // Guarantee English language tag

    const allVoices = window.speechSynthesis.getVoices();
    if (selectedVoiceNameRef.current) {
      const match = allVoices.find(v => v.name === selectedVoiceNameRef.current);
      if (match) {
        utterance.voice = match;
        utterance.lang = match.lang;
      }
    } else {
      // Pick best English voice
      const best = allVoices.find(v => 
        v.lang.startsWith('en') && (
          v.name.includes('Natural') || 
          v.name.includes('Google US English') ||
          v.name.includes('Jenny') || 
          v.name.includes('Zira') || 
          v.name.includes('Samantha') ||
          v.name.includes('Heera')
        )
      ) || allVoices.find(v => v.lang.startsWith('en'));

      if (best) {
        utterance.voice = best;
        utterance.lang = best.lang;
      }
    }

    const onFinish = () => {
      // Allow 800ms cooldown for laptop speaker acoustics and room reverb to dissipate completely
      setTimeout(() => {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        if (micModeRef.current === 'auto') {
          startListening();
        }
      }, 800);
    };

    utterance.onend = onFinish;
    utterance.onerror = onFinish;
    window.speechSynthesis.speak(utterance);
  };

  const testVoice = () => {
    speakWithBrowser("Hello! I am Doctor Clara, your clinical assistant at Nexov Health.");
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
          if (micModeRef.current === 'auto') {
            startListening();
          }
        }, 800);
      };

      audio.onended = onFinish;
      audio.onerror = onFinish;
      audio.play();
    } catch (e) {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      if (micModeRef.current === 'auto') {
        startListening();
      }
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
      if (!isSpeakingRef.current && micModeRef.current === 'auto') {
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
        <div className="pt-2 pb-2 px-6 text-center">
          <div className="relative inline-block my-1">
            <div className={`w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-emerald-500 via-teal-400 to-cyan-500 ${isSpeaking ? 'ring-4 ring-emerald-500/20' : ''}`}>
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

          <h3 className="text-sm font-bold text-white tracking-tight">Clara</h3>
          <p className="text-[10px] text-zinc-400 font-medium">Nexov Clinical Dispatcher</p>
          
          <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[10px] font-mono text-emerald-400">
            <Clock className="w-3 h-3" />
            <span>{formatTimer(duration)}</span>
          </div>

          {/* Audio Engine Mode, Voice & Language Switcher Toolbar */}
          {callState === 'connected' && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 mt-2">
              <button
                type="button"
                onClick={() => switchLanguage(language === 'en-IN' ? 'en-US' : 'en-IN')}
                className="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 text-[9.5px] font-mono text-zinc-300 transition-colors flex items-center gap-1"
                title="Click to toggle between Indian English and US English speech recognition"
              >
                <span>{language === 'en-IN' ? '🇮🇳 Indian Accent' : '🇺🇸 US Accent'}</span>
              </button>
              <button
                type="button"
                onClick={() => switchMicMode(micMode === 'tap' ? 'auto' : 'tap')}
                className="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 text-[9.5px] font-mono text-emerald-300 transition-colors flex items-center gap-1"
                title="Toggle between Tap to Speak and Hands-free mode"
              >
                <span>{micMode === 'tap' ? '🎙️ Tap-to-Talk' : '🔄 Hands-Free'}</span>
              </button>

              {/* Voice Selector Pill & Instant Test */}
              {availableVoices.length > 0 && (
                <div className="flex items-center gap-1 bg-white/[0.06] border border-white/10 rounded-full px-2 py-0.5 text-[9.5px] font-mono text-cyan-300">
                  <Volume2 className="w-2.5 h-2.5 text-cyan-400" />
                  <select
                    value={selectedVoiceName}
                    onChange={(e) => {
                      setSelectedVoiceName(e.target.value);
                      selectedVoiceNameRef.current = e.target.value;
                    }}
                    className="bg-transparent text-cyan-200 outline-none text-[9.5px] cursor-pointer max-w-[95px] truncate"
                    title="Choose synthesizer voice"
                  >
                    {availableVoices.map((v, i) => (
                      <option key={i} value={v.name} className="bg-zinc-900 text-white">
                        {v.name.replace(/(Desktop|Online \(Natural\)|English \(United States\)|English \(India\))/gi, '').trim() || v.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={testVoice}
                    className="ml-0.5 px-1 py-0.2 rounded bg-cyan-500/20 hover:bg-cyan-500/40 text-cyan-200 font-bold text-[9px]"
                    title="Play voice preview"
                  >
                    Test
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Fluid Siri-Style Audio Visualizer Bar */}
          {callState === 'connected' && (
            <div className="flex items-center justify-center gap-1 mt-2 h-5">
              {[20, 45, 65, 80, 50, 90, 70, 85, 40, 60, 35].map((h, i) => (
                <div 
                  key={i} 
                  className={`w-1 rounded-full transition-all duration-150 ${
                    isSpeaking 
                      ? 'bg-gradient-to-t from-cyan-500 to-teal-300' 
                      : isListening 
                        ? 'bg-gradient-to-t from-emerald-500 to-green-300 animate-pulse' 
                        : 'bg-white/20'
                  }`}
                  style={{ 
                    height: isSpeaking ? `${Math.max(6, Math.random() * (h / 3.5))}px` : isListening ? `${Math.max(4, Math.random() * 12)}px` : '3px',
                    opacity: isSpeaking || isListening ? 0.9 : 0.2
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Live Conversation Chat & Digital Passes (Inside Phone) */}
        <div 
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-4 py-2 space-y-2 text-xs border-y border-white/[0.06] my-1 scroll-smooth"
        >
          {transcripts.map((t, idx) => (
            <div 
              key={idx}
              className={`flex flex-col ${t.speaker === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div 
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 leading-relaxed text-[11.5px] shadow-sm ${
                  t.speaker === 'user'
                    ? 'bg-emerald-600 text-white rounded-br-none'
                    : 'bg-[#151c2a] text-zinc-200 border border-white/[0.08] rounded-bl-none'
                }`}
              >
                {t.text}
              </div>
              <span className="text-[9px] text-zinc-500 mt-0.5 px-1 font-mono">
                {t.timestamp}
              </span>
            </div>
          ))}

          {/* Live Interim Speech Preview Bubble (Before sending) */}
          {liveTranscript && (
            <div className="flex flex-col items-end animate-fadeIn">
              <div className="max-w-[90%] rounded-2xl px-3.5 py-2 leading-relaxed text-[11.5px] bg-emerald-950/80 text-emerald-200 border border-emerald-500/40 shadow-lg rounded-br-none flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5 text-[9.5px] font-mono text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  <span>Hearing you in real-time...</span>
                </div>
                <div className="italic">"{liveTranscript}"</div>
                <div className="flex items-center justify-end gap-2 pt-1 border-t border-emerald-500/20">
                  <button
                    type="button"
                    onClick={() => { setLiveTranscript(''); liveTranscriptRef.current = ''; }}
                    className="text-[10px] text-zinc-400 hover:text-white px-1.5 py-0.5"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => { sendUtterance(liveTranscript); setLiveTranscript(''); liveTranscriptRef.current = ''; }}
                    className="text-[10px] bg-emerald-500 hover:bg-emerald-400 text-black font-bold px-2.5 py-0.5 rounded-full shadow"
                  >
                    Send Now
                  </button>
                </div>
              </div>
              <span className="text-[9px] text-emerald-400 mt-0.5 px-1 font-mono">
                Listening
              </span>
            </div>
          )}

          {/* Apple Wallet Style Clinical Pass Card */}
          {lastConfirmation && (
            <div className="rounded-2xl p-3.5 bg-gradient-to-br from-[#101e25] via-[#0c181f] to-[#071015] border border-emerald-500/40 text-xs shadow-2xl animate-fadeIn relative overflow-hidden my-1">
              <div className="flex items-center justify-between border-b border-white/10 pb-2 mb-2">
                <div className="flex items-center gap-1.5 text-emerald-400 font-semibold text-[10.5px] font-mono tracking-wider">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  CONFIRMED CLINIC PASS
                </div>
                <span className="text-[10px] font-mono text-zinc-400">
                  {lastConfirmation.id}
                </span>
              </div>

              <div className="space-y-0.5 text-[11px]">
                <div className="text-white font-bold text-sm">
                  {lastConfirmation.doctor}
                </div>
                <div className="text-emerald-400 font-medium text-[10.5px]">
                  {lastConfirmation.specialty}
                </div>
                <div className="text-zinc-300 pt-1 flex items-center justify-between text-[11px]">
                  <span>{lastConfirmation.date}</span>
                  <span className="font-semibold text-white">{lastConfirmation.slot}</span>
                </div>
              </div>

              {/* Verified Phone Badge */}
              <div className="mt-2.5 pt-2 border-t border-dashed border-white/10 flex items-center justify-between text-[10px] font-mono text-zinc-400">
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
          <div className="px-5 py-1 flex items-center justify-between text-[10px] font-mono">
            {isSpeaking ? (
              <span className="flex items-center gap-1.5 text-cyan-300">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                Clara speaking (mic paused)
              </span>
            ) : isListening ? (
              <span className="flex items-center gap-1.5 text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                Listening to you... (tap Done when finished)
              </span>
            ) : isMuted ? (
              <span className="flex items-center gap-1.5 text-amber-400">
                <MicOff className="w-3 h-3 text-amber-400" />
                Muted
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-zinc-400">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-500" />
                Tap microphone below to speak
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
          <div className="px-4 py-1 flex flex-wrap gap-1.5">
            {[
              { label: "Check Dr. Patel slots", text: "Can you check Dr. Sarah Patel's available slots?" },
              { label: "Book 10:30 AM (9876543210)", text: "Please book the 10:30 AM slot. My phone number is 9876543210." },
              { label: "Confirm phone number", text: "Yes, that is my correct phone number." },
              { label: "Cancel for 9876543210", text: "I need to cancel my appointment for 9876543210." }
            ].map((chip, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => sendUtterance(chip.text)}
                className="text-[10.5px] px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-emerald-500/20 text-zinc-300 hover:text-emerald-300 border border-white/[0.08] transition-all font-medium active:scale-95"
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
            className="px-4 pt-1 pb-1.5 flex items-center gap-2"
          >
            <input 
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Or type here..."
              className="flex-1 bg-[#121824] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
            />
            <button
              type="submit"
              className="p-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-semibold transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* Physical Call Bottom Controls */}
        <div className="px-6 pt-2 pb-5 flex items-center justify-between border-t border-white/[0.06] bg-[#070b13]/90">
          
          {/* Quick Verbal Confirm Shortcut */}
          <button 
            type="button"
            onClick={() => sendUtterance("Yes, that is my correct phone number.")}
            className="p-3 rounded-full bg-white/[0.06] border border-white/[0.08] text-zinc-300 hover:text-emerald-400 hover:bg-white/10 transition-all flex flex-col items-center gap-0.5"
            title="Confirm Phone Number"
          >
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
          </button>

          {/* Central Hero Tap-to-Talk / Mic Button */}
          <button
            type="button"
            onClick={handleMicToggle}
            disabled={isSpeaking}
            className={`px-6 py-3 rounded-full font-semibold text-xs transition-all flex items-center gap-2 shadow-lg active:scale-95 ${
              isSpeaking
                ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50'
                : isListening
                  ? 'bg-rose-500 text-white animate-pulse shadow-rose-500/40 ring-4 ring-rose-500/20'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-emerald-500/30'
            }`}
          >
            {isSpeaking ? (
              <>
                <Volume2 className="w-4 h-4 animate-bounce" />
                <span>Clara Speaking</span>
              </>
            ) : isListening ? (
              <>
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                <span>Done (Send)</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                <span>Tap to Speak</span>
              </>
            )}
          </button>

          {/* End Call Button */}
          <button 
            type="button"
            onClick={endCall}
            className="p-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-xl shadow-rose-600/30 transition-transform active:scale-95"
            title="End Call"
          >
            <PhoneOff className="w-5 h-5" />
          </button>

        </div>

      </div>
    </div>
  );
}
