"""
NexovAI Voice AI Doctor Appointment Assistant
Automated End-to-End Voice Flow Verification Script
"""

import asyncio
import json
import websockets

async def recv_agent_transcript(ws):
    """Read WebSocket frames until receiving an agent transcript."""
    while True:
        raw = await ws.recv()
        msg = json.loads(raw)
        mtype = msg.get("type")
        if mtype == "transcript" and msg.get("speaker") == "agent":
            return msg.get("text", "")
        elif mtype in ["booking_confirmed", "cancellation_confirmed", "tool_executed"]:
            print(f"  [SERVER EVENT]: {mtype} -> {msg.get('tool') or msg.get('appointment', {}).get('id')}")

async def run_voice_flow_test():
    import sys, os
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from database import seed_data
    seed_data()  # Reset to fresh seed data
    uri = "ws://127.0.0.1:8000/ws/call"
    print("=" * 60)
    print("STARTING END-TO-END VOICE CALL SIMULATION TEST")
    print("=" * 60)
    
    async with websockets.connect(uri) as ws:
        # Step 1: Wait for connected state
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "call_state":
                print(f"[STATE]: {msg.get('state')}")
                if msg.get("state") == "connected":
                    break

        # Greeting from Clara
        greeting = await recv_agent_transcript(ws)
        print(f"[CLARA]: {greeting}\n")
        assert "Clara" in greeting
        
        # Step 2: Caller checks availability
        caller_msg = "Can you check if Dr. Sarah Patel has any available slots?"
        print(f"[CALLER]: {caller_msg}")
        await ws.send(json.dumps({"type": "speech_utterance", "text": caller_msg}))
        
        resp = await recv_agent_transcript(ws)
        print(f"[CLARA]: {resp}\n")
        assert "Patel" in resp or "slot" in resp.lower()

        # Step 3: Caller requests booking with phone number
        caller_book = "Please book the 10:30 AM slot. My phone number is 9876543210"
        print(f"[CALLER]: {caller_book}")
        await ws.send(json.dumps({"type": "speech_utterance", "text": caller_book}))
        
        # Clara MUST read back the number to confirm per rules!
        confirm_req = await recv_agent_transcript(ws)
        print(f"[CLARA (Phone Confirmation Prompt)]: {confirm_req}\n")
        assert "9" in confirm_req and ("confirm" in confirm_req.lower() or "correct" in confirm_req.lower())
        
        # Step 4: Caller confirms the phone number verbally
        caller_yes = "Yes, that is correct, please proceed."
        print(f"[CALLER]: {caller_yes}")
        await ws.send(json.dumps({"type": "speech_utterance", "text": caller_yes}))
        
        # Clara confirms booking
        book_confirmed = await recv_agent_transcript(ws)
        print(f"[CLARA (Booking Finalized)]: {book_confirmed}\n")
        assert "confirmed" in book_confirmed.lower() or "APT-" in book_confirmed

        # Step 5: Test multi-turn cancellation flow (where caller initially doesn't provide phone number)
        print("\n--- Testing Multi-Turn Cancellation with Context Memory ---")
        caller_cancel_initial = "I need to cancel my appointment."
        print(f"[CALLER]: {caller_cancel_initial}")
        await ws.send(json.dumps({"type": "speech_utterance", "text": caller_cancel_initial}))
        
        cancel_prompt = await recv_agent_transcript(ws)
        print(f"[CLARA (Asks for Phone)]: {cancel_prompt}\n")
        assert "phone number" in cancel_prompt.lower()
        
        # Caller responds with phone number
        caller_phone_reply = "My phone number is 9876543210"
        print(f"[CALLER]: {caller_phone_reply}")
        await ws.send(json.dumps({"type": "speech_utterance", "text": caller_phone_reply}))
        
        cancel_verify = await recv_agent_transcript(ws)
        print(f"[CLARA (Reads Back Phone for Confirmation)]: {cancel_verify}\n")
        assert "9" in cancel_verify and ("verify" in cancel_verify.lower() or "correct" in cancel_verify.lower())
        
        # Caller confirms verbally
        caller_confirm_cancel = "Yes, cancel it."
        print(f"[CALLER]: {caller_confirm_cancel}")
        await ws.send(json.dumps({"type": "speech_utterance", "text": caller_confirm_cancel}))
        
        cancel_done = await recv_agent_transcript(ws)
        print(f"[CLARA (Cancellation Finalized)]: {cancel_done}\n")
        assert "cancelled" in cancel_done.lower() or "released" in cancel_done.lower()

        # Hang up
        await ws.send(json.dumps({"type": "hangup"}))
        print("=" * 60)
        print("✓ ALL END-TO-END VOICE ASSIGNMENT TESTS PASSED PERFECTLY!")
        print("=" * 60)

if __name__ == "__main__":
    asyncio.run(run_voice_flow_test())
