"""
NexovAI Voice AI Doctor Appointment Assistant
Tools Definition & Handler Module
Implements check_doctor_availability, book_appointment, and cancel_appointment
"""

import json
from typing import Dict, Any, Optional, Callable
from database import check_availability, book_appointment_record, cancel_appointment_record, list_doctors

# Global listener for tool events (for real-time dashboard UI updates)
_event_listeners = []

def register_tool_listener(callback: Callable[[str, Dict[str, Any], Any], None]):
    """Register a callback for tool executions: callback(tool_name, args, result)"""
    if callback not in _event_listeners:
        _event_listeners.append(callback)

def unregister_tool_listener(callback: Callable[[str, Dict[str, Any], Any], None]):
    if callback in _event_listeners:
        _event_listeners.remove(callback)

def _notify_listeners(tool_name: str, args: Dict[str, Any], result: Any):
    for listener in list(_event_listeners):
        try:
            listener(tool_name, args, result)
        except Exception as e:
            print(f"[Tools] Error in listener callback: {e}")

# Tool 1: check_doctor_availability
def execute_check_doctor_availability(
    doctor_name: Optional[str] = None,
    specialty: Optional[str] = None,
    date: Optional[str] = None
) -> Dict[str, Any]:
    """
    Checks open slots for a doctor, medical specialty, or specific date.
    Returns list of matching doctors and their available time slots.
    """
    results = check_availability(doctor_name=doctor_name, specialty=specialty, slot_date=date)
    
    if not results:
        # If no specific slot found, list all active doctors so the agent can suggest alternatives
        all_docs = list_doctors()
        doc_summaries = [f"{d['name']} ({d['specialty']})" for d in all_docs]
        response = {
            "status": "not_found",
            "message": f"No open slots found for the requested criteria. Available doctors on staff: {', '.join(doc_summaries)}.",
            "available_slots": []
        }
    else:
        # Group by doctor and date
        grouped = {}
        for r in results:
            key = f"{r['doctor_name']} ({r['specialty']}) on {r['slot_date']}"
            if key not in grouped:
                grouped[key] = []
            grouped[key].append(r['time_slot'])
            
        slot_descriptions = [f"{k}: {', '.join(v)}" for k, v in grouped.items()]
        response = {
            "status": "success",
            "message": f"Found available slots: {'; '.join(slot_descriptions)}.",
            "slots": results
        }
        
    _notify_listeners("check_doctor_availability", {"doctor_name": doctor_name, "specialty": specialty, "date": date}, response)
    return response

# Tool 2: book_appointment
def execute_book_appointment(
    patient_phone: str,
    doctor_name: str,
    date: str,
    time_slot: str,
    patient_name: str = "Valued Patient",
    reason: Optional[str] = "Consultation"
) -> Dict[str, Any]:
    """
    Books a confirmed appointment slot for the patient.
    Note: The caller MUST have verbally spoken and confirmed their phone number.
    """
    res = book_appointment_record(
        patient_phone=patient_phone,
        doctor_name=doctor_name,
        appointment_date=date,
        time_slot=time_slot,
        patient_name=patient_name or "Valued Patient",
        reason=reason or "General Consultation"
    )
    
    _notify_listeners("book_appointment", {
        "patient_phone": patient_phone,
        "doctor_name": doctor_name,
        "date": date,
        "time_slot": time_slot,
        "patient_name": patient_name
    }, res)
    
    return res

# Tool 3: cancel_appointment
def execute_cancel_appointment(
    patient_phone: str,
    appointment_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Cancels an existing appointment using the caller's spoken phone number.
    """
    res = cancel_appointment_record(
        patient_phone=patient_phone,
        appointment_id=appointment_id
    )
    
    _notify_listeners("cancel_appointment", {
        "patient_phone": patient_phone,
        "appointment_id": appointment_id
    }, res)
    
    return res

# Function definitions formatted for Google Gemini (FunctionDeclaration schema)
GEMINI_TOOLS_SCHEMA = [
    {
        "function_declarations": [
            {
                "name": "check_doctor_availability",
                "description": "Checks available appointment slots for doctors. Can filter by doctor name, medical specialty (e.g. Cardiology, Dermatology, Pediatrics, General Medicine), or date (YYYY-MM-DD).",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "doctor_name": {
                            "type": "STRING",
                            "description": "Name or partial name of the doctor (e.g. 'Sarah Patel', 'Dr. Vance'). Optional."
                        },
                        "specialty": {
                            "type": "STRING",
                            "description": "Medical specialty (e.g. 'Cardiology', 'Dermatology', 'Pediatrics', 'General Medicine'). Optional."
                        },
                        "date": {
                            "type": "STRING",
                            "description": "Target appointment date in YYYY-MM-DD format (e.g. '2026-11-25'). Optional."
                        }
                    }
                }
            },
            {
                "name": "book_appointment",
                "description": "Books a doctor appointment for the caller. CRITICAL: The caller MUST provide their phone number verbally, and you MUST read it back digit-by-digit to confirm before calling this tool.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "patient_phone": {
                            "type": "STRING",
                            "description": "The caller's contact phone number that was confirmed verbally (e.g. '987-654-3210' or '9876543210')."
                        },
                        "doctor_name": {
                            "type": "STRING",
                            "description": "Name of the doctor to book with (e.g. 'Dr. Sarah Patel')."
                        },
                        "date": {
                            "type": "STRING",
                            "description": "Date of appointment in YYYY-MM-DD format (e.g. '2026-11-25')."
                        },
                        "time_slot": {
                            "type": "STRING",
                            "description": "Time slot to book (e.g. '10:30 AM', '01:30 PM', '03:00 PM')."
                        },
                        "patient_name": {
                            "type": "STRING",
                            "description": "Optional name of caller if provided, else 'Valued Patient'."
                        },
                        "reason": {
                            "type": "STRING",
                            "description": "Optional medical reason or symptom mentioned by caller."
                        }
                    },
                    "required": ["patient_phone", "doctor_name", "date", "time_slot"]
                }
            },
            {
                "name": "cancel_appointment",
                "description": "Cancels an existing appointment using the caller's phone number. CRITICAL: You must read the phone number back to the caller to confirm before cancelling.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "patient_phone": {
                            "type": "STRING",
                            "description": "The caller's phone number used when the appointment was booked."
                        },
                        "appointment_id": {
                            "type": "STRING",
                            "description": "Optional appointment reference ID if provided by the caller (e.g. 'APT-1001')."
                        }
                    },
                    "required": ["patient_phone"]
                }
            }
        ]
    }
]

# Standard OpenAI-format tools (also supported by Pipecat tool registries)
PIPECAT_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "check_doctor_availability",
            "description": "Checks available appointment slots for doctors. Can filter by doctor name, specialty, or date.",
            "parameters": {
                "type": "object",
                "properties": {
                    "doctor_name": {"type": "string", "description": "Doctor name or surname."},
                    "specialty": {"type": "string", "description": "Specialty like Cardiology, Dermatology, Pediatrics, General Medicine."},
                    "date": {"type": "string", "description": "Date in YYYY-MM-DD format."}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "book_appointment",
            "description": "Books a doctor appointment. Caller's phone number MUST be verbally collected and read back for confirmation first.",
            "parameters": {
                "type": "object",
                "properties": {
                    "patient_phone": {"type": "string", "description": "Spoken phone number."},
                    "doctor_name": {"type": "string", "description": "Doctor name."},
                    "date": {"type": "string", "description": "Appointment date YYYY-MM-DD."},
                    "time_slot": {"type": "string", "description": "Time slot e.g. '10:30 AM'."},
                    "patient_name": {"type": "string", "description": "Caller name if given."},
                    "reason": {"type": "string", "description": "Reason for visit."}
                },
                "required": ["patient_phone", "doctor_name", "date", "time_slot"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "cancel_appointment",
            "description": "Cancels an existing appointment using the caller's spoken phone number.",
            "parameters": {
                "type": "object",
                "properties": {
                    "patient_phone": {"type": "string", "description": "Caller's phone number."},
                    "appointment_id": {"type": "string", "description": "Optional appointment ID."}
                },
                "required": ["patient_phone"]
            }
        }
    }
]

SYSTEM_PROMPT = """You are 'Clara', the empathetic and efficient AI voice receptionist for Nexov Health Clinic.
Your job is to assist callers with:
1. Checking doctors' availability and specialties
2. Booking a new doctor's appointment
3. Cancelling an existing appointment

CLINIC DOCTORS & SPECIALTIES:
- Dr. Sarah Patel (Cardiology) - Heart & cardiovascular health
- Dr. Marcus Vance (Dermatology) - Skin, hair & cosmetic care
- Dr. Elena Rostova (Pediatrics) - Infant, child & adolescent care
- Dr. David Kim (General Medicine) - Primary care, annual physicals, routine ailments

STRICT CONVERSATIONAL RULES:
1. IDENTIFICATION ONLY BY PHONE NUMBER: The caller has NO login, NO password, NO OTP, and NO caller-ID. You identify them ONLY by the phone number they speak to you out loud.
2. VERBAL CONFIRMATION MANDATE: Whenever booking OR cancelling, you MUST read the phone number back to the caller digit-by-digit or in clear blocks to confirm (e.g., "Just to make sure I have that right, your phone number is 9 8 7, 6 5 4, 3 2 1 0, correct?"). Only execute the booking or cancellation once they confirm or agree!
3. VOICE-OPTIMIZED RESPONSES: Keep your responses concise, warm, natural, and conversational. Do not output Markdown lists, asterisks, tables, or long blocks of text because your response will be read aloud by ElevenLabs text-to-speech.
4. ONE SEAMLESS CONVERSATION: You can seamlessly handle checking availability, booking, and cancelling in the same phone call without restarting.
5. GREETING: On the start of the call, greet the caller warmly: "Hello, thank you for calling Nexov Health Clinic! My name is Clara. How can I help you with your appointment today?"
"""
