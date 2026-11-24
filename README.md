# NexovAI Voice AI Doctor Appointment Assistant

A production-grade, voice-first clinical assistant built with **Pipecat**, **ElevenLabs**, and **Google Gemini**, paired with a bespoke real-time hospital dashboard and floating smartphone calling interface.

Designed for the **NexovAI SDE (Forward Deployed Engineer) Internship Round 1 Assignment**.

---

## Architecture & Pipeline Overview

The system implements a real-time full-duplex voice pipeline matching the specification:

```
[Caller Microphone]
       │ (16kHz PCM Audio Chunks)
       ▼
[FastAPI WebSocket Transport]
       │
       ▼
[Silero VAD Analyzer]  ──▶ Voice Activity Detection & barge-in interruption
       │
       ▼
[ElevenLabs STT]       ──▶ Real-time speech-to-text streaming
       │
       ▼
[Google Gemini 2.0]    ──▶ LLM reasoning with native function calling
       │                      ├── check_doctor_availability()
       │                      ├── book_appointment()
       │                      └── cancel_appointment()
       ▼
[ElevenLabs TTS]       ──▶ Natural clinical voice synthesis (Voice: Rachel / Clara)
       │
       ▼
[Caller Audio Speaker]
```

### LLM Specifications
- **Model**: Google Gemini (`gemini-2.0-flash-exp` / `gemini-1.5-flash`)
- **Reasoning**: Chosen for its fast sub-300ms time-to-first-token, native tool declaration schema, and generous free tier for high-throughput client calls.
- **Tools Registered**:
  1. `check_doctor_availability`: Checks open slots filtered by doctor name, medical specialty, or target date.
  2. `book_appointment`: Books a confirmed slot using the caller's spoken phone number.
  3. `cancel_appointment`: Cancels an existing appointment using the caller's spoken phone number and returns the slot back to the clinic's schedule.

---

## Core Assignment Rules & Clinical Logic

1. **Identity Solely by Spoken Phone**:
   - No login screens, passwords, OTPs, or caller IDs. The caller is identified solely by the phone number they speak aloud.
2. **Mandatory Verbal Confirmation**:
   - The AI agent (`Clara`) reads the phone number back digit-by-digit to the caller before booking or cancelling (e.g. *"Just to make sure I have that right, your phone number is 9 8 7, 6 5 4, 3 2 1 0, correct?"*).
3. **End-to-End Multiturn Session**:
   - The caller can check doctor availability, reserve an open slot, and cancel an existing appointment in a single continuous phone conversation without dropping the call.
4. **Instant Dashboard Reflection**:
   - The web dashboard synchronizes bidirectionally via WebSockets. When Clara books or cancels an appointment, the dashboard highlights the updated table row in real time with audio-visual feedback.

---

## Bonus Features Implemented

- **Silero VAD**: Low-latency Voice Activity Detection implemented in the Pipecat pipeline for natural turn-taking and barge-in.
- **Smartphone Call Experience**:
  - Realistic call states: **Ringing** (with synthetic telecom dual-frequency ring tone) &rarr; **Connected** &rarr; **Ended**.
  - Call duration counter (`00:15`, `00:16`...).
  - Live animated audio waveform visualizer responding to voice speech.
  - Live transcript chat stream directly inside the phone screen.
  - In-phone booking confirmation ticket cards.
  - Mute/Unmute microphone toggle, Quick Voice Utterance suggestion chips, and red End Call button.
- **Telecom Sound Synthesis**: Built-in Web Audio API synthesizer for phone ringing, double-ping connect chime, and hangup tones (no external asset dependencies).

---

## Project Structure

```
nexov-voice-agent/
├── backend/
│   ├── main.py              # FastAPI server (REST APIs, static hosting & WebSockets)
│   ├── pipeline.py          # Pipecat 1.17 Voice Pipeline (VAD -> STT -> Gemini -> TTS)
│   ├── voice_service.py     # Voice session manager, STT/TTS bridges & fallback NLP
│   ├── tools.py             # Function declarations & execution handlers
│   ├── database.py          # SQLite thread-safe store for Doctors, Slots, Appointments
│   ├── test_voice_flow.py   # Automated end-to-end verification script
│   └── requirements.txt     # Python backend dependencies
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── DoctorList.jsx         # Doctors grid, date tabs & open slots badges
│   │   │   ├── AppointmentTable.jsx   # Live registry, phone filter, highlight pulse
│   │   │   └── PhoneCallModal.jsx     # Floating smartphone call interface
│   │   ├── utils/
│   │   │   └── audio.js               # Web Audio API telecom sound synthesizer
│   │   ├── App.jsx                    # Clinic dashboard, metrics bar, sync listeners
│   │   └── main.jsx
│   ├── package.json
│   ├── vite.config.js
│   └── tailwind.config.js
├── run.py                   # Unified single-command launcher
├── .env.example             # Template for API keys
├── .gitignore
└── README.md
```

---

## Quickstart Guide

### Prerequisites
- Python 3.10+
- Node.js 18+ & npm

### 1. Setup Environment
Clone the repository and create your virtual environment:

```bash
git clone <your-repo-link>
cd nexov-voice-agent

# Create Python virtual environment
python -m venv venv

# Activate virtual environment
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

# Install backend dependencies
pip install -r backend/requirements.txt
```

### 2. Configure API Keys
Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Edit `.env` with your keys:
```ini
# Google Gemini (https://aistudio.google.com/)
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.0-flash-exp

# ElevenLabs (https://elevenlabs.io/)
ELEVENLABS_API_KEY=your_elevenlabs_api_key_here
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM
```
*(Note: If keys are omitted during evaluation, the application automatically runs in demo mode so all booking, verbal phone readbacks, and UI synchronization work immediately without crashing.)*

### 3. Build Frontend & Run Server

#### Option A: Unified Single-Command Run (Recommended)
```bash
python run.py
```
This automatically checks dependencies, compiles the frontend bundle, starts the backend on `http://localhost:8000`, and opens your default browser.

#### Option B: Run Services Individually
```bash
# Terminal 1: Backend
cd backend
python -m uvicorn main:app --port 8000 --reload

# Terminal 2: Frontend (Dev server with Hot Module Reload)
cd frontend
npm install
npm run dev
# Opens at http://localhost:3000
```

---

## Automated Verification Test

To verify the complete conversational voice pipeline programmatically, run the automated end-to-end test:

```bash
python backend/test_voice_flow.py
```

This verifies:
1. Inbound call connection & Clara greeting.
2. Checking doctor availability (`check_doctor_availability`).
3. Spoken phone collection and **verbal readback confirmation prompt**.
4. Booking finalization (`book_appointment`).
5. In-session cancellation (`cancel_appointment`) and slot release.

---

## Author
- **Applicant**: Niswan G
- **Position**: SDE Intern (Forward Deployed Engineer) @ NexovAI
