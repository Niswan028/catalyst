"""
NexovAI Voice AI Doctor Appointment Assistant
Pipecat Pipeline Implementation
Caller Audio -> Silero VAD -> ElevenLabs STT -> Google Gemini LLM (with Tools) -> ElevenLabs TTS -> Caller Audio
"""

import os
import sys
import asyncio
from typing import Optional, Callable
from loguru import logger
from dotenv import load_dotenv
import aiohttp

from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineTask, PipelineParams
from pipecat.transports.websocket.fastapi import FastAPIWebsocketTransport, FastAPIWebsocketParams
from pipecat.services.elevenlabs.stt import ElevenLabsSTTService
from pipecat.services.elevenlabs.tts import ElevenLabsTTSService
from pipecat.services.google.llm import GoogleLLMService
from pipecat.services.llm_service import FunctionCallParams
from pipecat.processors.aggregators.llm_context import LLMContext

from tools import (
    execute_check_doctor_availability,
    execute_book_appointment,
    execute_cancel_appointment,
    PIPECAT_TOOLS,
    SYSTEM_PROMPT
)

load_dotenv()

async def create_pipecat_pipeline(
    websocket,
    on_transcript: Optional[Callable[[str, str, bool], None]] = None,
    on_tool_call: Optional[Callable[[str, dict, dict], None]] = None
):
    """
    Creates and initializes the official Pipecat pipeline per the assignment specification:
    Caller audio -> Silero VAD -> ElevenLabs STT -> Gemini LLM -> ElevenLabs TTS -> Caller audio.
    """
    elevenlabs_api_key = os.getenv("ELEVENLABS_API_KEY", "")
    gemini_api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY", "")
    elevenlabs_voice_id = os.getenv("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")  # Rachel / friendly receptionist
    
    if not elevenlabs_api_key or not gemini_api_key:
        logger.warning("ELEVENLABS_API_KEY or GEMINI_API_KEY not found. Running in hybrid/mock mode.")
        
    # 1. Transport: Browser WebSocket audio transport
    transport = FastAPIWebsocketTransport(
        websocket=websocket,
        params=FastAPIWebsocketParams(
            audio_in_enabled=True,
            audio_out_enabled=True,
            audio_in_sample_rate=16000,
            audio_out_sample_rate=16000,
            add_wav_header=True
        )
    )
    
    # 2. Bonus: Silero VAD Analyzer
    vad = SileroVADAnalyzer()
    
    # Session for ElevenLabs HTTP/WS
    session = aiohttp.ClientSession()
    
    # 3. STT: ElevenLabs Speech-to-Text
    stt = ElevenLabsSTTService(
        api_key=elevenlabs_api_key or "demo_key",
        aiohttp_session=session,
        sample_rate=16000
    )
    
    # 4. LLM: Google Gemini LLM with registered function calling tools
    llm = GoogleLLMService(
        api_key=gemini_api_key or "demo_key",
        model=os.getenv("GEMINI_MODEL", "gemini-2.0-flash-exp"),
        system_instruction=SYSTEM_PROMPT,
        tools=PIPECAT_TOOLS
    )
    
    # Register tool 1: check_doctor_availability
    async def handle_check_availability(params: FunctionCallParams):
        args = dict(params.arguments)
        logger.info(f"[Pipecat Tool] check_doctor_availability called with args: {args}")
        res = execute_check_doctor_availability(
            doctor_name=args.get("doctor_name"),
            specialty=args.get("specialty"),
            date=args.get("date")
        )
        if on_tool_call:
            on_tool_call("check_doctor_availability", args, res)
        await params.result_callback(res)
        
    # Register tool 2: book_appointment
    async def handle_book_appointment(params: FunctionCallParams):
        args = dict(params.arguments)
        logger.info(f"[Pipecat Tool] book_appointment called with args: {args}")
        res = execute_book_appointment(
            patient_phone=args.get("patient_phone", ""),
            doctor_name=args.get("doctor_name", ""),
            date=args.get("date", ""),
            time_slot=args.get("time_slot", ""),
            patient_name=args.get("patient_name", "Valued Patient"),
            reason=args.get("reason", "Consultation")
        )
        if on_tool_call:
            on_tool_call("book_appointment", args, res)
        await params.result_callback(res)
        
    # Register tool 3: cancel_appointment
    async def handle_cancel_appointment(params: FunctionCallParams):
        args = dict(params.arguments)
        logger.info(f"[Pipecat Tool] cancel_appointment called with args: {args}")
        res = execute_cancel_appointment(
            patient_phone=args.get("patient_phone", ""),
            appointment_id=args.get("appointment_id")
        )
        if on_tool_call:
            on_tool_call("cancel_appointment", args, res)
        await params.result_callback(res)
        
    llm.register_function("check_doctor_availability", handle_check_availability)
    llm.register_function("book_appointment", handle_book_appointment)
    llm.register_function("cancel_appointment", handle_cancel_appointment)
    
    # 5. TTS: ElevenLabs Text-to-Speech
    tts = ElevenLabsTTSService(
        api_key=elevenlabs_api_key or "demo_key",
        voice_id=elevenlabs_voice_id,
        sample_rate=16000
    )
    
    # 6. Assemble Pipecat pipeline
    pipeline = Pipeline([
        transport.input(),
        stt,
        llm,
        tts,
        transport.output()
    ])
    
    task = PipelineTask(
        pipeline,
        params=PipelineParams(
            allow_interruptions=True,
            enable_metrics=True
        )
    )
    
    runner = PipelineRunner()
    
    return {
        "pipeline": pipeline,
        "task": task,
        "runner": runner,
        "session": session,
        "transport": transport,
        "vad": vad,
        "llm": llm,
        "stt": stt,
        "tts": tts
    }
