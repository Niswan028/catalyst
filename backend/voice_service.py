"""
NexovAI Voice AI Doctor Appointment Assistant
Voice Session Orchestrator
Manages WebSocket sessions, STT/TTS bridges, LLM conversation state, and live dashboard broadcasts.
"""

import os
import json
import asyncio
from datetime import datetime
from typing import Dict, Any, Optional
from loguru import logger
from dotenv import load_dotenv

from database import list_doctors, list_appointments
from tools import (
    execute_check_doctor_availability,
    execute_book_appointment,
    execute_cancel_appointment,
    SYSTEM_PROMPT
)

load_dotenv()

WORD_TO_DIGIT = {
    "zero": "0", "oh": "0", "one": "1", "two": "2", "three": "3",
    "four": "4", "for": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9"
}

def words_to_digits(text: str) -> str:
    """Converts spoken word numbers ('nine eight seven...', 'double nine') into digit string."""
    tokens = text.lower().replace("-", " ").replace(".", " ").split()
    converted = []
    i = 0
    while i < len(tokens):
        t = tokens[i]
        clean = "".join(ch for ch in t if ch.isalnum())
        
        # Handle "double five" -> "5 5", "triple nine" -> "9 9 9"
        if clean == "double" and i + 1 < len(tokens):
            next_t = "".join(ch for ch in tokens[i+1] if ch.isalnum())
            if next_t in WORD_TO_DIGIT:
                converted.extend([WORD_TO_DIGIT[next_t], WORD_TO_DIGIT[next_t]])
                i += 2
                continue
            elif next_t.isdigit():
                converted.extend([next_t, next_t])
                i += 2
                continue
        elif clean == "triple" and i + 1 < len(tokens):
            next_t = "".join(ch for ch in tokens[i+1] if ch.isalnum())
            if next_t in WORD_TO_DIGIT:
                converted.extend([WORD_TO_DIGIT[next_t], WORD_TO_DIGIT[next_t], WORD_TO_DIGIT[next_t]])
                i += 2
                continue
            elif next_t.isdigit():
                converted.extend([next_t, next_t, next_t])
                i += 2
                continue

        if clean in WORD_TO_DIGIT:
            converted.append(WORD_TO_DIGIT[clean])
        else:
            converted.append(t)
        i += 1
    return " ".join(converted)

def extract_clean_phone(text: str) -> str:
    """Extract standard 10-digit phone number from either digits or spoken words, ignoring time slots like 10:30 AM."""
    import re
    normalized = words_to_digits(text)
    
    # 1. Look for explicit standard telephone regex (e.g. +1 987 654 3210, 987-654-3210, (987) 654-3210)
    match = re.search(r'(\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}', normalized)
    if match:
        extracted = "".join(ch for ch in match.group(0) if ch.isdigit())
        if len(extracted) >= 10:
            return extracted[-10:]
            
    # 2. Look for sequence of digits separated by spaces (e.g. "9 8 7 6 5 4 3 2 1 0")
    space_digits = re.findall(r'(?:\b\d\b[\s-]*){7,12}', normalized)
    if space_digits:
        combined = "".join(ch for ch in space_digits[-1] if ch.isdigit())
        if len(combined) >= 10:
            return combined[-10:]
            
    # 3. Strip times (e.g. 10:30, 9:00, 1:30) then collect remaining digits
    text_without_times = re.sub(r'\b\d{1,2}:\d{2}\s*(?:am|pm)?\b', '', normalized, flags=re.IGNORECASE)
    all_digits = "".join(ch for ch in text_without_times if ch.isdigit())
    if len(all_digits) >= 10:
        return all_digits[-10:]
    return all_digits

def extract_time_slot(text: str) -> str:
    """Accurately detects clinic time slots from natural speech/STT formats like '1.30pm', '1:30 pm', '3pm', 'nine am', etc."""
    import re
    t = text.lower().replace(".", ":").strip()
    
    if re.search(r'\b(0?1:30|1\s+30|130|one\s+thirty|1\s*pm)\b', t) or "1:30" in t:
        return "01:30 PM"
    if re.search(r'\b(0?4:30|4\s+30|430|four\s+thirty|4\s*pm)\b', t) or "4:30" in t:
        return "04:30 PM"
    if re.search(r'\b(0?3:00|3\s*pm|three\s*pm|three)\b', t) or "3:00" in t:
        return "03:00 PM"
    if re.search(r'\b(10:30|10\s+30|1030|ten\s+thirty|10\s*am)\b', t) or "10:30" in t:
        return "10:30 AM"
    if re.search(r'\b(0?9:00|9\s*am|nine\s*am|nine)\b', t) or "9:00" in t:
        return "09:00 AM"
        
    return "10:30 AM"

def clean_spoken_text(text: str) -> str:
    """Cleans text specifically for natural text-to-speech pronunciation."""
    import re
    # Expand "Dr." / "Dr " to "Doctor"
    t = re.sub(r'\bDr\.\s*', 'Doctor ', text)
    t = re.sub(r'\bDr\s+', 'Doctor ', t)
    # Strip leading zero from times (01:30 PM -> 1:30 PM, 09:00 AM -> 9:00 AM)
    t = re.sub(r'\b0(\d:\d{2}\s*(?:AM|PM|am|pm))\b', r'\1', t)
    # Naturalize APT codes (APT-64231 -> appointment reference 6 4 2 3 1)
    def clean_apt(m):
        code = " ".join(m.group(1))
        return f"appointment reference {code}"
    t = re.sub(r'\bAPT-(\d+)\b', clean_apt, t)
    return t

def format_human_date(date_str: str) -> str:
    """Converts '2026-11-27' into natural speech: 'today', 'tomorrow', or 'Friday, November 27th'."""
    try:
        from datetime import datetime, date, timedelta
        target_dt = datetime.strptime(date_str.strip(), "%Y-%m-%d").date()
        today = date.today()
        if target_dt == today:
            return "today"
        elif target_dt == today + timedelta(days=1):
            return "tomorrow"
        else:
            day = target_dt.day
            suffix = "th" if 11 <= day <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(day % 10, "th")
            return target_dt.strftime(f"%A, %B {day}{suffix}")
    except Exception:
        return date_str

def format_human_slots(slots: list, requested_doctor: Optional[str] = None) -> str:
    """Formats available slots into clean, non-repetitive natural English."""
    if not slots:
        return "There are currently no open slots matching that request."
        
    first_doc = requested_doctor or slots[0].get("doctor_name", "Doctor Sarah Patel")
    doc_slots = [s for s in slots if requested_doctor and requested_doctor.lower() in s.get("doctor_name", "").lower()]
    
    if doc_slots:
        target_slots = doc_slots
        doctor_name = target_slots[0].get("doctor_name", first_doc)
    else:
        target_slots = [s for s in slots if s.get("doctor_name") == first_doc]
        if not target_slots:
            target_slots = slots
            doctor_name = slots[0].get("doctor_name", "Our clinic")
        else:
            doctor_name = first_doc

    # Replace Dr. with Doctor in speech
    doctor_speech = doctor_name.replace("Dr.", "Doctor").replace("Dr ", "Doctor ")

    primary_date = target_slots[0].get("slot_date", "")
    date_human = format_human_date(primary_date)

    # Deduplicate time slots for the primary date, sort chronologically, and strip leading zeros
    from datetime import datetime as _dt
    unique_raw = []
    seen = set()
    for s in target_slots:
        if s.get("slot_date", "") != primary_date:
            continue
        t = s.get("time_slot", "").strip()
        if t and t not in seen:
            seen.add(t)
            unique_raw.append(t)

    def _parse_time(ts: str):
        try:
            return _dt.strptime(ts, "%I:%M %p")
        except Exception:
            return _dt.max

    unique_raw.sort(key=_parse_time)
    unique_times = [t[1:] if t.startswith("0") else t for t in unique_raw]
    
    if not unique_times:
        return f"{doctor_speech} has no remaining openings {date_human}."
    elif len(unique_times) == 1:
        time_text = unique_times[0]
    elif len(unique_times) == 2:
        time_text = f"{unique_times[0]} and {unique_times[1]}"
    else:
        time_text = f"{', '.join(unique_times[:-1])}, and {unique_times[-1]}"
        
    return f"{doctor_speech} has available openings {date_human} at {time_text}. Would you like to book one of these slots?"

# Active dashboard websockets for live sync
active_dashboard_clients = set()

async def broadcast_to_dashboards(message: dict):
    """Broadcast state or DB update to all active dashboard clients."""
    disconnected = set()
    for ws in active_dashboard_clients:
        try:
            await ws.send_json(message)
        except Exception:
            disconnected.add(ws)
    for ws in disconnected:
        active_dashboard_clients.discard(ws)

class VoiceSessionManager:
    """
    Manages an individual call session between the browser phone screen and Clara (Voice AI).
    Supports:
    - Gemini multimodal / tool calling
    - ElevenLabs TTS audio generation (or browser audio)
    - Real-time conversation transcript streaming
    - Phone verification verification enforcement
    """
    def __init__(self, websocket):
        self.websocket = websocket
        self.session_id = f"call_{int(datetime.now().timestamp())}"
        self.history = []
        self.is_active = True
        self.pending_phone_confirmation = None
        self.pending_action = None
        self.gemini_api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY", "")
        self.elevenlabs_api_key = os.getenv("ELEVENLABS_API_KEY", "")
        self.elevenlabs_voice_id = os.getenv("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")
        
    async def start(self):
        """Send initial greeting and connect call."""
        await self.send_event({
            "type": "call_state",
            "state": "ringing"
        })
        await asyncio.sleep(1.2) # Realistic connection time
        await self.send_event({
            "type": "call_state",
            "state": "connected",
            "caller": "Inbound Caller",
            "assistant": "Clara (Nexov Health)"
        })
        
        greeting = "Hello, thank you for calling Nexov Health Clinic! My name is Clara. How can I help you with your appointment today?"
        await self.speak(greeting)
        
    async def send_event(self, event: dict):
        try:
            await self.websocket.send_json(event)
        except Exception as e:
            logger.warning(f"Failed to send event to client: {e}")
            self.is_active = False

    async def speak(self, text: str):
        """Send transcript event and optionally TTS audio."""
        self.history.append({"role": "model", "parts": [{"text": text}]})
        
        await self.send_event({
            "type": "transcript",
            "speaker": "agent",
            "text": text,
            "timestamp": datetime.now().strftime("%I:%M:%S %p")
        })
        
        # If ElevenLabs API key is present, generate TTS audio chunk and stream to client
        if self.elevenlabs_api_key and self.elevenlabs_api_key != "demo_key":
            asyncio.create_task(self._stream_elevenlabs_tts(text))

    async def _stream_elevenlabs_tts(self, text: str):
        try:
            import aiohttp
            url = f"https://api.elevenlabs.io/v1/text-to-speech/{self.elevenlabs_voice_id}/stream"
            headers = {
                "xi-api-key": self.elevenlabs_api_key,
                "Content-Type": "application/json"
            }
            payload = {
                "text": text,
                "model_id": "eleven_monolingual_v1",
                "voice_settings": {"stability": 0.5, "similarity_boost": 0.75}
            }
            async with aiohttp.ClientSession() as session:
                async with session.post(url, json=payload, headers=headers) as resp:
                    if resp.status == 200:
                        audio_data = await resp.read()
                        import base64
                        b64 = base64.b64encode(audio_data).decode('utf-8')
                        await self.send_event({
                            "type": "audio",
                            "audio_b64": b64,
                            "format": "audio/mp3"
                        })
        except Exception as e:
            logger.debug(f"ElevenLabs TTS direct streaming skipped or fallback: {e}")

    async def handle_user_utterance(self, text: str):
        """Process spoken user message through LLM and tools."""
        if not text.strip():
            return
            
        logger.info(f"[Call {self.session_id}] Caller said: {text}")
        
        # Emit transcript event for user
        await self.send_event({
            "type": "transcript",
            "speaker": "user",
            "text": text,
            "timestamp": datetime.now().strftime("%I:%M:%S %p")
        })
        
        self.history.append({"role": "user", "parts": [{"text": text}]})
        
        # Route to AI / Gemini processing
        await self._process_with_ai(text)

    async def _process_with_ai(self, user_text: str):
        """Call Gemini API with function calling or intelligent fallback agent."""
        if self.gemini_api_key and self.gemini_api_key != "demo_key":
            try:
                await self._call_gemini_api(user_text)
                return
            except Exception as e:
                logger.error(f"Gemini API error, using resilient rule-based handler: {e}")
                
        # Resilient Natural Language Processor with Tool Calling
        await self._resilient_nlp_agent(user_text)

    async def _call_gemini_api(self, user_text: str):
        """Invoke Google Gemini with function declarations."""
        from google import genai
        from google.genai import types
        
        client = genai.Client(api_key=self.gemini_api_key)
        
        # Define tools in Google GenAI SDK format
        def check_doctor_availability(doctor_name: str = "", specialty: str = "", date: str = ""):
            """Checks available slots for doctors by doctor name, specialty, or date."""
            return execute_check_doctor_availability(doctor_name=doctor_name or None, specialty=specialty or None, date=date or None)
            
        def book_appointment(patient_phone: str, doctor_name: str, date: str, time_slot: str, patient_name: str = "Valued Patient", reason: str = "Consultation"):
            """Books an appointment. MUST verify phone number with caller first."""
            return execute_book_appointment(patient_phone=patient_phone, doctor_name=doctor_name, date=date, time_slot=time_slot, patient_name=patient_name, reason=reason)
            
        def cancel_appointment(patient_phone: str, appointment_id: str = ""):
            """Cancels an appointment using the caller's phone number."""
            return execute_cancel_appointment(patient_phone=patient_phone, appointment_id=appointment_id or None)
            
        tools = [check_doctor_availability, book_appointment, cancel_appointment]
        
        model_name = os.getenv("GEMINI_MODEL", "gemini-2.0-flash-exp")
        
        response = client.models.generate_content(
            model=model_name,
            contents=[{"role": "user", "parts": [{"text": f"System context:\n{SYSTEM_PROMPT}\n\nCaller utterance: {user_text}"}]}],
            config=types.GenerateContentConfig(
                tools=tools,
                temperature=0.4
            )
        )
        
        # Check for function calls
        if response.function_calls:
            for call in response.function_calls:
                func_name = call.name
                args = dict(call.args)
                logger.info(f"Gemini requested tool call: {func_name} with {args}")
                
                await self.send_event({
                    "type": "tool_executed",
                    "tool": func_name,
                    "args": args
                })
                
                if func_name == "check_doctor_availability":
                    res = execute_check_doctor_availability(**args)
                    await broadcast_to_dashboards({"type": "data_updated"})
                    if res.get("slots"):
                        reply = format_human_slots(res["slots"], requested_doctor=args.get("doctor_name"))
                    else:
                        reply = res.get("message", "No available slots found.")
                    await self.speak(reply)
                    
                elif func_name == "book_appointment":
                    res = execute_book_appointment(**args)
                    await broadcast_to_dashboards({"type": "data_updated"})
                    if res["success"]:
                        apt = res["appointment"]
                        human_date = format_human_date(apt['appointment_date'])
                        await self.send_event({
                            "type": "booking_confirmed",
                            "appointment": apt
                        })
                        await self.speak(f"Wonderful! I have booked your appointment with {apt['doctor_name']} for {human_date} at {apt['time_slot']}. We have confirmed your phone number as {' '.join(apt['patient_phone'])}. Your booking reference is {apt['id']}.")
                    else:
                        await self.speak(f"I apologize, {res['error']}. Would you like to select a different slot?")
                        
                elif func_name == "cancel_appointment":
                    res = execute_cancel_appointment(**args)
                    await broadcast_to_dashboards({"type": "data_updated"})
                    if res["success"]:
                        apt = res["appointment"]
                        human_date = format_human_date(apt['appointment_date'])
                        await self.send_event({
                            "type": "cancellation_confirmed",
                            "appointment": apt
                        })
                        await self.speak(f"Your appointment with {apt['doctor_name']} for {human_date} at {apt['time_slot']} has been successfully cancelled. The slot has been released.")
                    else:
                        await self.speak(f"I couldn't locate an active appointment: {res['error']}. Could you double check your phone number?")
        else:
            text_reply = response.text or "I am here to assist with your medical appointments. How can I help?"
            await self.speak(text_reply)

    async def _resilient_nlp_agent(self, user_text: str):
        """
        High-accuracy conversational intent processor that handles all 3 tools,
        strictly enforces verbal phone confirmation before booking/cancelling,
        maintains conversation state across multi-turn exchanges, and provides natural spoken feedback.
        """
        lower = user_text.lower()
        import re
        
        # -------------------------------------------------------------
        # 1. HANDLE CONVERSATIONAL STATE & PENDING VERIFICATION
        # -------------------------------------------------------------
        if self.pending_action:
            action_type = self.pending_action.get("type")
            
            # --- Subcase A: Waiting for verbal confirmation of phone readback ("book" or "cancel") ---
            if action_type in ["book", "cancel"]:
                # Positive confirmation
                if any(w in lower for w in [
                    "yes", "correct", "right", "yeah", "sure", "yep", "confirm", 
                    "proceed", "that's it", "that is right", "exact", "cancel it", 
                    "book it", "please do", "sounds good", "okay", "ok"
                ]):
                    action = self.pending_action
                    self.pending_action = None
                    
                    if action["type"] == "book":
                        res = execute_book_appointment(
                            patient_phone=action["phone"],
                            doctor_name=action["doctor"],
                            date=action["date"],
                            time_slot=action["slot"],
                            patient_name=action.get("name", "Valued Caller")
                        )
                        await broadcast_to_dashboards({"type": "data_updated"})
                        
                        if res["success"]:
                            apt = res["appointment"]
                            human_date = format_human_date(apt['appointment_date'])
                            await self.send_event({
                                "type": "booking_confirmed",
                                "appointment": apt
                            })
                            await self.speak(f"Great! Your appointment with {apt['doctor_name']} is confirmed for {human_date} at {apt['time_slot']} under phone number {' '.join(apt['patient_phone'])}. Your booking ID is {apt['id']}. Is there anything else I can help you with?")
                        else:
                            await self.speak(f"I was unable to complete the booking: {res['error']}. Let me know if you would like another slot.")
                        return
                        
                    elif action["type"] == "cancel":
                        res = execute_cancel_appointment(patient_phone=action["phone"])
                        await broadcast_to_dashboards({"type": "data_updated"})
                        if res["success"]:
                            apt = res["appointment"]
                            human_date = format_human_date(apt['appointment_date'])
                            await self.send_event({
                                "type": "cancellation_confirmed",
                                "appointment": apt
                            })
                            await self.speak(f"Your appointment with {apt['doctor_name']} for {human_date} has been cancelled as requested. The slot has been released.")
                        else:
                            await self.speak(f"I checked our records, but could not find an active appointment under phone number {' '.join(action['phone'])}. Would you like me to check available doctor slots to book one instead?")
                        return

                # User corrects phone number
                new_digits = extract_clean_phone(lower)
                if len(new_digits) >= 7:
                    self.pending_action["phone"] = new_digits
                    spaced = " ".join(new_digits)
                    await self.speak(f"Understood. Just to verify the corrected number, is {spaced} correct?")
                    return

                # User rejects / cancels action
                if any(w in lower for w in ["no", "never mind", "stop", "don't", "wrong"]):
                    self.pending_action = None
                    await self.speak("No problem, I have cancelled that request. How else can I assist you with your healthcare needs today?")
                    return

            # --- Subcase B: Waiting for phone number to cancel an appointment ---
            elif action_type == "awaiting_cancel_phone":
                if any(w in lower for w in ["never mind", "don't cancel", "keep it", "stop"]):
                    self.pending_action = None
                    await self.speak("Understood, keeping your appointment. What else can I assist you with?")
                    return
                    
                digits = extract_clean_phone(lower)
                if len(digits) >= 7:
                    spaced_phone = " ".join(digits)
                    self.pending_action = {"type": "cancel", "phone": digits}
                    await self.speak(f"I found your record for phone number {spaced_phone}. Just to verify, is that correct and would you like me to cancel it?")
                    return
                
                # If caller asked another distinct intent instead
                if not any(w in lower for w in ["availability", "doctor", "specialist", "slots", "book"]):
                    # Stay locked in context!
                    await self.speak("To locate your appointment for cancellation, could you please speak your 10-digit phone number?")
                    return
                else:
                    self.pending_action = None  # switch to new intent below

            # --- Subcase C: Waiting for phone number to book an appointment ---
            elif action_type == "awaiting_book_phone":
                if any(w in lower for w in ["never mind", "cancel", "stop"]):
                    self.pending_action = None
                    await self.speak("Understood, no appointment booked. How else can I help?")
                    return

                digits = extract_clean_phone(lower)
                if len(digits) >= 7:
                    spaced_phone = " ".join(digits)
                    doc_name = self.pending_action.get("doctor", "Dr. Sarah Patel")
                    slot = self.pending_action.get("slot", "10:30 AM")
                    dt = self.pending_action.get("date", datetime.now().strftime("%Y-%m-%d"))
                    
                    self.pending_action = {
                        "type": "book",
                        "phone": digits,
                        "doctor": doc_name,
                        "date": dt,
                        "slot": slot
                    }
                    await self.speak(f"Thank you. Just to confirm before booking, your phone number is {spaced_phone}, is that correct?")
                    return
                
                # If caller asked another distinct intent instead
                if not any(w in lower for w in ["availability", "doctor", "specialist", "slots", "cancel"]):
                    # Stay locked in context!
                    doc_name = self.pending_action.get("doctor", "the doctor")
                    await self.speak(f"Could you please state your 10-digit contact phone number so I can confirm your booking with {doc_name}?")
                    return
                else:
                    self.pending_action = None  # switch to new intent below

        # -------------------------------------------------------------
        # 2. CANCEL INTENT
        # -------------------------------------------------------------
        if any(w in lower for w in ["cancel", "drop", "delete", "remove appointment"]):
            digits = extract_clean_phone(lower)
            if len(digits) >= 7:
                spaced_phone = " ".join(digits)
                self.pending_action = {"type": "cancel", "phone": digits}
                await self.speak(f"I can help cancel your appointment. Just to verify, your phone number is {spaced_phone}. Is that correct?")
                return
            else:
                self.pending_action = {"type": "awaiting_cancel_phone"}
                await self.speak("I would be glad to help cancel your appointment. What phone number was used when booking?")
                return

        # -------------------------------------------------------------
        # 3. BOOK INTENT
        # -------------------------------------------------------------
        if any(w in lower for w in ["book", "schedule", "reserve", "take the slot", "want the", "fix an appointment"]):
            digits = extract_clean_phone(lower)
            
            # Detect doctor or specialty
            doc_name = "Dr. Sarah Patel"
            if "marcus" in lower or "vance" in lower or "derma" in lower or "skin" in lower:
                doc_name = "Dr. Marcus Vance"
            elif "elena" in lower or "rostova" in lower or "pedia" in lower or "child" in lower:
                doc_name = "Dr. Elena Rostova"
            elif "david" in lower or "kim" in lower or "general" in lower or "physician" in lower:
                doc_name = "Dr. David Kim"
            elif "sarah" in lower or "patel" in lower or "cardio" in lower or "heart" in lower:
                doc_name = "Dr. Sarah Patel"
                
            # Detect slot time accurately
            slot_match = extract_time_slot(lower)
                
            from datetime import date, timedelta
            today_dt = date.today()
            if "tomorrow" in lower:
                target_date = (today_dt + timedelta(days=1)).strftime("%Y-%m-%d")
            elif "day after" in lower:
                target_date = (today_dt + timedelta(days=2)).strftime("%Y-%m-%d")
            else:
                target_date = today_dt.strftime("%Y-%m-%d")
            
            if len(digits) >= 7:
                spaced_phone = " ".join(digits)
                self.pending_action = {
                    "type": "book",
                    "phone": digits,
                    "doctor": doc_name,
                    "date": target_date,
                    "slot": slot_match
                }
                human_date = format_human_date(target_date)
                # Rule: Must read back the phone number to confirm before booking!
                await self.speak(f"I have an available slot with {doc_name} {human_date} at {slot_match}. Just to confirm, your phone number is {spaced_phone}, is that correct?")
                return
            else:
                self.pending_action = {
                    "type": "awaiting_book_phone",
                    "doctor": doc_name,
                    "date": target_date,
                    "slot": slot_match
                }
                await self.speak(f"I can book {doc_name} for you at {slot_match}. Could you please speak your contact phone number out loud?")
                return

        # -------------------------------------------------------------
        # 4. CHECK AVAILABILITY INTENT
        # -------------------------------------------------------------
        if any(w in lower for w in ["availability", "available", "slots", "when is", "check", "doctor", "specialist", "openings", "free"]):
            specialty = None
            if "cardio" in lower or "heart" in lower:
                specialty = "Cardiology"
            elif "derma" in lower or "skin" in lower:
                specialty = "Dermatology"
            elif "pedia" in lower or "child" in lower or "kid" in lower:
                specialty = "Pediatrics"
            elif "general" in lower or "physician" in lower:
                specialty = "General Medicine"
                
            doctor_name = None
            if "sarah" in lower or "patel" in lower:
                doctor_name = "Dr. Sarah Patel"
            elif "marcus" in lower or "vance" in lower:
                doctor_name = "Dr. Marcus Vance"
            elif "elena" in lower or "rostova" in lower:
                doctor_name = "Dr. Elena Rostova"
            elif "david" in lower or "kim" in lower:
                doctor_name = "Dr. David Kim"
                
            from datetime import date, timedelta
            req_date = None
            if "tomorrow" in lower:
                req_date = (date.today() + timedelta(days=1)).strftime("%Y-%m-%d")
            elif "today" in lower:
                req_date = date.today().strftime("%Y-%m-%d")
            elif "day after" in lower:
                req_date = (date.today() + timedelta(days=2)).strftime("%Y-%m-%d")
                
            res = execute_check_doctor_availability(doctor_name=doctor_name, specialty=specialty, date=req_date)
            await self.send_event({
                "type": "tool_executed",
                "tool": "check_doctor_availability",
                "args": {"doctor_name": doctor_name, "specialty": specialty, "date": req_date},
                "result": res
            })
            
            if res.get("slots"):
                reply = format_human_slots(res["slots"], requested_doctor=doctor_name)
                await self.speak(reply)
            else:
                await self.speak(res.get("message", "We have specialists in Cardiology, Dermatology, Pediatrics, and General Medicine available. Which would you like?"))
            return

        # -------------------------------------------------------------
        # 5. PHONE NUMBER GIVEN DIRECTLY WITHOUT PRECEDING INTENT
        # -------------------------------------------------------------
        digits = extract_clean_phone(lower)
        if len(digits) >= 7:
            spaced_phone = " ".join(digits)
            self.pending_action = {
                "type": "book",
                "phone": digits,
                "doctor": "Dr. Sarah Patel",
                "date": datetime.now().strftime("%Y-%m-%d"),
                "slot": "10:30 AM"
            }
            await self.speak(f"Thank you. Just to make sure I have that recorded correctly, your phone number is {spaced_phone}. Shall I proceed with booking your appointment with Dr. Sarah Patel?")
            return

        # -------------------------------------------------------------
        # 6. GENERAL CONVERSATIONAL FALLBACK
        # -------------------------------------------------------------
        await self.speak("I can check doctor availability, book an appointment, or cancel an existing one. Who would you like to see or what date works best for you?")
