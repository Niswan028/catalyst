"""
NexovAI Voice AI Doctor Appointment Assistant
Comprehensive Test Suite: Tests all edge cases, phone formats, word digits, and tools
"""

import asyncio
import json
import websockets
import requests
import sys

BASE_HTTP = "http://127.0.0.1:8000"
WS_CALL_URL = "ws://127.0.0.1:8000/ws/call"
WS_DASHBOARD_URL = "ws://127.0.0.1:8000/ws/dashboard"

async def recv_agent_speech(ws):
    """Wait for agent speech transcript, printing any intermediate tool notifications."""
    while True:
        raw = await ws.recv()
        msg = json.loads(raw)
        mtype = msg.get("type")
        if mtype == "transcript" and msg.get("speaker") == "agent":
            return msg.get("text", "")
        elif mtype in ["booking_confirmed", "cancellation_confirmed", "tool_executed"]:
            print(f"      [EVENT]: {mtype} ({msg.get('tool') or msg.get('appointment', {}).get('id')})")

async def test_rest_apis():
    print("\n[TEST 1] Verifying REST APIs...")
    # 1. Health
    r = requests.get(f"{BASE_HTTP}/api/health")
    assert r.status_code == 200, f"Health check failed: {r.text}"
    health = r.json()
    assert health["status"] == "healthy"
    print("   ✓ GET /api/health passed:", health["llm_provider"])

    # 2. Reset Data
    r = requests.post(f"{BASE_HTTP}/api/reset-data")
    assert r.status_code == 200
    print("   ✓ POST /api/reset-data passed")

    # 3. Doctors List
    r = requests.get(f"{BASE_HTTP}/api/doctors")
    assert r.status_code == 200
    docs = r.json()["doctors"]
    assert len(docs) == 4
    print(f"   ✓ GET /api/doctors passed: {len(docs)} physicians active")

    # 4. Appointments List
    r = requests.get(f"{BASE_HTTP}/api/appointments")
    assert r.status_code == 200
    apts = r.json()["appointments"]
    assert len(apts) >= 1
    print(f"   ✓ GET /api/appointments passed: {len(apts)} seed appointments")

async def test_websocket_live_sync():
    print("\n[TEST 2] Verifying Real-Time Dashboard WebSocket Sync...")
    async with websockets.connect(WS_DASHBOARD_URL) as ws_dash:
        # Trigger an update via REST to test broadcast
        requests.post(f"{BASE_HTTP}/api/reset-data")
        raw = await asyncio.wait_for(ws_dash.recv(), timeout=3.0)
        msg = json.loads(raw)
        assert msg.get("type") in ["data_updated", "tool_notification"]
        print("   ✓ Dashboard WebSocket received real-time broadcast:", msg.get("type"))

async def test_voice_conversational_edge_cases():
    print("\n[TEST 3] Verifying Voice Agent End-to-End & Spoken Word Digits...")
    async with websockets.connect(WS_CALL_URL) as ws:
        # 1. Connect
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "call_state" and msg.get("state") == "connected":
                break

        greeting = await recv_agent_speech(ws)
        print("   ✓ Inbound Greeting:", greeting[:50] + "...")

        # 2. Specialty search test
        print("   - Inquiring by specialty: 'Are there any dermatology openings tomorrow?'")
        await ws.send(json.dumps({"type": "speech_utterance", "text": "Are there any dermatology openings tomorrow?"}))
        reply = await recv_agent_speech(ws)
        print("   ✓ Clara:", reply[:80] + "...")
        assert "Vance" in reply or "slot" in reply.lower() or "dermatology" in reply.lower()

        # 3. Spoken Words Phone Number Booking: "nine eight seven six five four three two one zero"
        print("   - Spoken words phone test: 'Please book 01:30 PM with Dr. Vance. My number is nine eight seven six five four three two one zero'")
        await ws.send(json.dumps({
            "type": "speech_utterance",
            "text": "Please book 01:30 PM with Dr. Vance. My number is nine eight seven six five four three two one zero"
        }))
        confirm_prompt = await recv_agent_speech(ws)
        print("   ✓ Clara Verbal Readback:", confirm_prompt)
        assert "9 8 7 6 5 4 3 2 1 0" in confirm_prompt or "9876543210" in confirm_prompt
        assert "confirm" in confirm_prompt.lower() or "correct" in confirm_prompt.lower()

        # 4. Caller verbally confirms
        print("   - Caller confirms: 'Yes, that is correct, please proceed'")
        await ws.send(json.dumps({"type": "speech_utterance", "text": "Yes, that is correct, please proceed"}))
        book_result = await recv_agent_speech(ws)
        print("   ✓ Clara Final Confirmation:", book_result)
        assert "confirmed" in book_result.lower() or "APT-" in book_result

        # 5. Non-existent cancellation check (Edge case!)
        print("   - Edge Case: Cancel non-existent phone '5551112222'")
        await ws.send(json.dumps({"type": "speech_utterance", "text": "I want to cancel an appointment for 5551112222"}))
        cancel_prompt = await recv_agent_speech(ws)
        print("   ✓ Clara asks to verify:", cancel_prompt)
        
        await ws.send(json.dumps({"type": "speech_utterance", "text": "Yes, correct"}))
        cancel_nonexistent = await recv_agent_speech(ws)
        print("   ✓ Clara gracefully handles non-existent booking:", cancel_nonexistent)
        assert "not find" in cancel_nonexistent.lower() or "no active" in cancel_nonexistent.lower() or "could not" in cancel_nonexistent.lower()

        # 6. Valid cancellation test
        print("   - Valid Cancellation: 'Please cancel my appointment for 9876543210'")
        await ws.send(json.dumps({"type": "speech_utterance", "text": "Please cancel my appointment for 9876543210"}))
        cancel_confirm = await recv_agent_speech(ws)
        print("   ✓ Clara Readback:", cancel_confirm)
        
        await ws.send(json.dumps({"type": "speech_utterance", "text": "Yes, that's right"}))
        cancel_done = await recv_agent_speech(ws)
        print("   ✓ Clara Cancellation Settled:", cancel_done)
        assert "cancelled" in cancel_done.lower() or "released" in cancel_done.lower()

        # Hang up
        await ws.send(json.dumps({"type": "hangup"}))
        print("   ✓ Call session terminated cleanly.")

async def main():
    print("=" * 70)
    print("  NEXOVAI CLINICAL VOICE AGENT - RIGOROUS VERIFICATION SUITE")
    print("=" * 70)
    await test_rest_apis()
    await test_websocket_live_sync()
    await test_voice_conversational_edge_cases()
    print("\n" + "=" * 70)
    print("  ✓ ALL TESTS PASSED: REST, WEBSOCKET SYNC, SPOKEN WORDS & TOOLS")
    print("=" * 70)

if __name__ == "__main__":
    asyncio.run(main())
