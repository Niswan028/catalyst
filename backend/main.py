"""
NexovAI Voice AI Doctor Appointment Assistant
FastAPI Backend Server
Exposes REST APIs for doctors/appointments, WebSocket for the Voice Agent,
and real-time live synchronization with the frontend dashboard.
"""

import os
import sys
import asyncio
from typing import Optional, List
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from loguru import logger
from dotenv import load_dotenv

import pipecat
from database import (
    init_db,
    seed_data,
    list_doctors,
    list_appointments,
    check_availability,
    book_appointment_record,
    cancel_appointment_record
)
from tools import (
    execute_check_doctor_availability,
    execute_book_appointment,
    execute_cancel_appointment,
    register_tool_listener
)
from voice_service import VoiceSessionManager, active_dashboard_clients, broadcast_to_dashboards

load_dotenv()

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Initializing NexovAI Voice AI Clinic Backend...")
    init_db()
    main_loop = asyncio.get_running_loop()
    def on_tool_event(tool_name, args, result):
        try:
            coro1 = broadcast_to_dashboards({
                "type": "tool_notification",
                "tool": tool_name,
                "args": args,
                "result": result
            })
            coro2 = broadcast_to_dashboards({"type": "data_updated"})
            if main_loop and main_loop.is_running():
                asyncio.run_coroutine_threadsafe(coro1, main_loop)
                asyncio.run_coroutine_threadsafe(coro2, main_loop)
        except Exception as e:
            logger.debug(f"Tool event broadcast skipped: {e}")
        
    register_tool_listener(on_tool_event)
    logger.info(f"Pipecat version: {pipecat.__version__}")
    yield
    logger.info("Shutting down NexovAI Voice AI Clinic Backend...")

app = FastAPI(
    title="NexovAI Voice AI Doctor Appointment Assistant",
    description="Real-time Voice AI Doctor Appointment Booking System using Pipecat, ElevenLabs & Gemini",
    version="1.0.0",
    lifespan=lifespan
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Pydantic Schemas
class BookRequest(BaseModel):
    patient_phone: str
    doctor_name: str
    date: str
    time_slot: str
    patient_name: Optional[str] = "Valued Caller"
    reason: Optional[str] = "Consultation"

class CancelRequest(BaseModel):
    patient_phone: str
    appointment_id: Optional[str] = None

# REST Endpoints
@app.get("/api/health")
async def get_health():
    return {
        "status": "healthy",
        "service": "NexovAI Voice AI Clinic Assistant",
        "pipecat_version": pipecat.__version__,
        "llm_provider": "Google Gemini (" + os.getenv("GEMINI_MODEL", "gemini-2.0-flash-exp") + ")",
        "stt_provider": "ElevenLabs",
        "tts_provider": "ElevenLabs",
        "vad_provider": "Silero VAD (ONNX)"
    }

@app.get("/api/doctors")
async def get_doctors():
    """Fetch all doctors and their live slot availability."""
    return {"doctors": list_doctors()}

@app.get("/api/appointments")
async def get_appointments(phone: Optional[str] = None):
    """Fetch all appointments or filter by phone number."""
    return {"appointments": list_appointments(phone=phone)}

@app.post("/api/reset-data")
async def reset_database():
    """Reset doctors, slots, and appointments to fresh initial demo state."""
    seed_data()
    await broadcast_to_dashboards({"type": "data_updated"})
    return {"success": True, "message": "Database reset to initial demo seeds."}

@app.post("/api/appointments/book")
async def book_appointment_api(req: BookRequest):
    res = execute_book_appointment(
        patient_phone=req.patient_phone,
        doctor_name=req.doctor_name,
        date=req.date,
        time_slot=req.time_slot,
        patient_name=req.patient_name,
        reason=req.reason
    )
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("error"))
    await broadcast_to_dashboards({"type": "data_updated"})
    return res

@app.post("/api/appointments/cancel")
async def cancel_appointment_api(req: CancelRequest):
    res = execute_cancel_appointment(
        patient_phone=req.patient_phone,
        appointment_id=req.appointment_id
    )
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("error"))
    await broadcast_to_dashboards({"type": "data_updated"})
    return res

# Live Sync WebSocket for Dashboard
@app.websocket("/ws/dashboard")
async def dashboard_websocket(websocket: WebSocket):
    await websocket.accept()
    active_dashboard_clients.add(websocket)
    logger.info("Dashboard client connected for live updates.")
    try:
        while True:
            data = await websocket.receive_text()
            # Respond to ping or request-refresh
            await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        active_dashboard_clients.discard(websocket)
        logger.info("Dashboard client disconnected.")

# Voice Call WebSocket for Phone Interface
@app.websocket("/ws/call")
async def voice_call_websocket(websocket: WebSocket):
    await websocket.accept()
    logger.info("Inbound call initiated from browser.")
    session = VoiceSessionManager(websocket)
    
    # Start call sequence (ringing -> connected -> greeting)
    asyncio.create_task(session.start())
    
    try:
        while session.is_active:
            msg = await websocket.receive_json()
            mtype = msg.get("type")
            
            if mtype == "speech_utterance":
                # Spoken caller transcript from browser speech recognition or STT
                text = msg.get("text", "")
                await session.handle_user_utterance(text)
                
            elif mtype == "hangup":
                logger.info(f"Call {session.session_id} hung up by caller.")
                await session.send_event({
                    "type": "call_state",
                    "state": "ended"
                })
                break
                
            elif mtype == "ping":
                await session.send_event({"type": "pong"})
                
    except WebSocketDisconnect:
        logger.info(f"WebSocket disconnected for call {session.session_id}")
    except Exception as e:
        logger.error(f"Error in call session: {e}")
    finally:
        session.is_active = False

# Serve static frontend if production build exists
frontend_dist = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend", "dist"))
if os.path.exists(frontend_dist):
    app.mount("/assets", StaticFiles(directory=os.path.join(frontend_dist, "assets")), name="assets")
    
    @app.get("/{full_path:path}")
    def serve_frontend(full_path: str):
        file_path = os.path.join(frontend_dist, full_path)
        if os.path.exists(file_path) and os.path.isfile(file_path):
            return FileResponse(file_path)
        return FileResponse(os.path.join(frontend_dist, "index.html"))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
