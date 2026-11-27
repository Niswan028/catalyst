"""
NexovAI Voice AI Doctor Appointment Assistant
Database Module: SQLite & In-Memory Store for Doctors, Slots, and Appointments
"""

import os
import sqlite3
import threading
from datetime import datetime, date, timedelta
from typing import List, Dict, Any, Optional

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "appointments.db")
_lock = threading.Lock()

DEFAULT_DOCTORS = [
    {
        "id": "doc_1",
        "name": "Dr. Sarah Patel",
        "specialty": "Cardiology",
        "experience": "14 years",
        "rating": 4.9,
        "avatar": "https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=256&h=256",
        "room": "Suite 302, Cardiac Wing",
        "fee": "$120"
    },
    {
        "id": "doc_2",
        "name": "Dr. Marcus Vance",
        "specialty": "Dermatology",
        "experience": "10 years",
        "rating": 4.8,
        "avatar": "https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&q=80&w=256&h=256",
        "room": "Suite 115, Derma Center",
        "fee": "$95"
    },
    {
        "id": "doc_3",
        "name": "Dr. Elena Rostova",
        "specialty": "Pediatrics",
        "experience": "12 years",
        "rating": 4.9,
        "avatar": "https://images.unsplash.com/photo-1551836022-d5d88e9218df?auto=format&fit=crop&q=80&w=256&h=256",
        "room": "Suite 204, Children's Clinic",
        "fee": "$85"
    },
    {
        "id": "doc_4",
        "name": "Dr. David Kim",
        "specialty": "General Medicine",
        "experience": "8 years",
        "rating": 4.7,
        "avatar": "https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&q=80&w=256&h=256",
        "room": "Suite 101, Family Practice",
        "fee": "$75"
    }
]

def _get_dates():
    today = date.today()
    return [
        (today).strftime("%Y-%m-%d"),
        (today + timedelta(days=1)).strftime("%Y-%m-%d"),
        (today + timedelta(days=2)).strftime("%Y-%m-%d")
    ]

def normalize_phone(phone: str) -> str:
    """Strip spaces, hyphens, and non-digit characters for matching."""
    if not phone:
        return ""
    digits = "".join(ch for ch in str(phone) if ch.isdigit())
    # If starts with country code 1 or 91 with 10 digits trailing, keep standard 10 or full
    return digits

def get_connection():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with _lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS doctors (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                specialty TEXT NOT NULL,
                experience TEXT,
                rating REAL,
                avatar TEXT,
                room TEXT,
                fee TEXT
            )
        """)
        
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS doctor_slots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                doctor_id TEXT NOT NULL,
                slot_date TEXT NOT NULL,
                time_slot TEXT NOT NULL,
                is_available INTEGER DEFAULT 1,
                FOREIGN KEY (doctor_id) REFERENCES doctors(id),
                UNIQUE(doctor_id, slot_date, time_slot)
            )
        """)
        
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS appointments (
                id TEXT PRIMARY KEY,
                patient_name TEXT,
                patient_phone TEXT NOT NULL,
                normalized_phone TEXT NOT NULL,
                doctor_id TEXT NOT NULL,
                doctor_name TEXT NOT NULL,
                specialty TEXT NOT NULL,
                appointment_date TEXT NOT NULL,
                time_slot TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'CONFIRMED',
                reason TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
        """)
        
        conn.commit()
        
        # Check if doctors are seeded
        cursor.execute("SELECT COUNT(*) FROM doctors")
        if cursor.fetchone()[0] == 0:
            seed_data(conn)
        else:
            conn.close()

def seed_data(conn=None):
    close_at_end = False
    if conn is None:
        conn = get_connection()
        close_at_end = True
        
    cursor = conn.cursor()
    cursor.execute("DELETE FROM doctor_slots")
    cursor.execute("DELETE FROM appointments")
    cursor.execute("DELETE FROM doctors")
    
    dates = _get_dates()
    standard_slots = ["09:00 AM", "10:30 AM", "01:30 PM", "03:00 PM", "04:30 PM"]
    
    for doc in DEFAULT_DOCTORS:
        cursor.execute("""
            INSERT INTO doctors (id, name, specialty, experience, rating, avatar, room, fee)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (doc["id"], doc["name"], doc["specialty"], doc["experience"], doc["rating"], doc["avatar"], doc["room"], doc["fee"]))
        
        for d in dates:
            for s in standard_slots:
                cursor.execute("""
                    INSERT INTO doctor_slots (doctor_id, slot_date, time_slot, is_available)
                    VALUES (?, ?, ?, 1)
                """, (doc["id"], d, s))
                
    # Add a couple of initial sample appointments
    sample_phone = "9876543210"
    today_str = dates[0]
    cursor.execute("""
        INSERT INTO appointments (id, patient_name, patient_phone, normalized_phone, doctor_id, doctor_name, specialty, appointment_date, time_slot, status, reason, created_at, updated_at)
        VALUES ('APT-1001', 'John Doe', '987-654-3210', ?, 'doc_1', 'Dr. Sarah Patel', 'Cardiology', ?, '09:00 AM', 'CONFIRMED', 'Annual Checkup', datetime('now'), datetime('now'))
    """, (sample_phone, today_str))
    
    # Mark that slot as unavailable
    cursor.execute("""
        UPDATE doctor_slots SET is_available = 0
        WHERE doctor_id = 'doc_1' AND slot_date = ? AND time_slot = '09:00 AM'
    """, (today_str,))
    
    conn.commit()
    if close_at_end:
        conn.close()

# Query methods
def list_doctors() -> List[Dict[str, Any]]:
    with _lock:
        conn = get_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM doctors")
        doctors = [dict(row) for row in cursor.fetchall()]
        
        # Attach slots
        for doc in doctors:
            cursor.execute("""
                SELECT slot_date, time_slot, is_available
                FROM doctor_slots
                WHERE doctor_id = ?
                ORDER BY slot_date ASC, time_slot ASC
            """, (doc["id"],))
            slots = [dict(row) for row in cursor.fetchall()]
            doc["slots"] = slots
            doc["available_slots_count"] = sum(1 for s in slots if s["is_available"] == 1)
        conn.close()
        return doctors

def check_availability(doctor_name: Optional[str] = None, specialty: Optional[str] = None, slot_date: Optional[str] = None) -> List[Dict[str, Any]]:
    with _lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        query = """
            SELECT d.id as doctor_id, d.name as doctor_name, d.specialty, d.room,
                   s.slot_date, s.time_slot
            FROM doctor_slots s
            JOIN doctors d ON s.doctor_id = d.id
            WHERE s.is_available = 1
        """
        params = []
        
        if doctor_name:
            query += " AND LOWER(d.name) LIKE ?"
            params.append(f"%{doctor_name.lower().strip()}%")
            
        if specialty:
            query += " AND LOWER(d.specialty) LIKE ?"
            params.append(f"%{specialty.lower().strip()}%")
            
        if slot_date:
            query += " AND s.slot_date = ?"
            params.append(slot_date.strip())
            
        query += " ORDER BY s.slot_date ASC, s.time_slot ASC LIMIT 10"
        
        cursor.execute(query, params)
        results = [dict(row) for row in cursor.fetchall()]
        conn.close()
        return results

def book_appointment_record(
    patient_phone: str,
    doctor_name: str,
    appointment_date: str,
    time_slot: str,
    patient_name: str = "Valued Caller",
    reason: str = "General Consultation"
) -> Dict[str, Any]:
    with _lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        norm_phone = normalize_phone(patient_phone)
        if not norm_phone or len(norm_phone) < 7:
            conn.close()
            return {"success": False, "error": f"Invalid phone number provided: '{patient_phone}'."}
            
        # Find doctor
        cursor.execute("SELECT id, name, specialty FROM doctors WHERE LOWER(name) LIKE ?", (f"%{doctor_name.lower().strip()}%",))
        doc = cursor.fetchone()
        if not doc:
            # Try specialty match
            cursor.execute("SELECT id, name, specialty FROM doctors WHERE LOWER(specialty) LIKE ?", (f"%{doctor_name.lower().strip()}%",))
            doc = cursor.fetchone()
            
        if not doc:
            conn.close()
            return {"success": False, "error": f"Doctor '{doctor_name}' was not found."}
            
        doctor_id = doc["id"]
        exact_doc_name = doc["name"]
        specialty = doc["specialty"]
        
        # Check slot availability
        cursor.execute("""
            SELECT id, is_available FROM doctor_slots
            WHERE doctor_id = ? AND slot_date = ? AND time_slot = ?
        """, (doctor_id, appointment_date, time_slot))
        slot_row = cursor.fetchone()
        
        if not slot_row:
            # If date format is flexible, fallback to nearest available slot
            conn.close()
            return {"success": False, "error": f"Slot {time_slot} on {appointment_date} is not on the schedule."}
            
        if slot_row["is_available"] == 0:
            conn.close()
            return {"success": False, "error": f"Slot {time_slot} on {appointment_date} with {exact_doc_name} is already booked."}
            
        # Book slot
        cursor.execute("UPDATE doctor_slots SET is_available = 0 WHERE id = ?", (slot_row["id"],))
        
        apt_id = f"APT-{int(datetime.now().timestamp()) % 100000:04d}"
        now_str = datetime.now().isoformat()
        
        cursor.execute("""
            INSERT INTO appointments (
                id, patient_name, patient_phone, normalized_phone,
                doctor_id, doctor_name, specialty, appointment_date,
                time_slot, status, reason, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, ?)
        """, (
            apt_id, patient_name, patient_phone, norm_phone,
            doctor_id, exact_doc_name, specialty, appointment_date,
            time_slot, reason, now_str, now_str
        ))
        
        conn.commit()
        
        cursor.execute("SELECT * FROM appointments WHERE id = ?", (apt_id,))
        created = dict(cursor.fetchone())
        conn.close()
        
        return {
            "success": True,
            "appointment": created,
            "message": f"Appointment {apt_id} confirmed with {exact_doc_name} on {appointment_date} at {time_slot} for phone number {patient_phone}."
        }

def cancel_appointment_record(patient_phone: str, appointment_id: Optional[str] = None) -> Dict[str, Any]:
    with _lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        norm_phone = normalize_phone(patient_phone)
        if not norm_phone or len(norm_phone) < 7:
            conn.close()
            return {"success": False, "error": f"Invalid phone number provided: '{patient_phone}'."}
            
        # Find active appointment
        query = "SELECT * FROM appointments WHERE status = 'CONFIRMED' AND (normalized_phone LIKE ? OR patient_phone LIKE ?)"
        params = [f"%{norm_phone[-10:]}%", f"%{patient_phone}%"]
        
        if appointment_id:
            query += " AND id = ?"
            params.append(appointment_id)
            
        query += " ORDER BY appointment_date ASC LIMIT 1"
        cursor.execute(query, params)
        apt = cursor.fetchone()
        
        if not apt:
            conn.close()
            return {
                "success": False,
                "error": f"No active appointment found for phone number {patient_phone}."
            }
            
        apt_dict = dict(apt)
        
        # Update status
        now_str = datetime.now().isoformat()
        cursor.execute("UPDATE appointments SET status = 'CANCELLED', updated_at = ? WHERE id = ?", (now_str, apt_dict["id"]))
        
        # Free slot back
        cursor.execute("""
            UPDATE doctor_slots SET is_available = 1
            WHERE doctor_id = ? AND slot_date = ? AND time_slot = ?
        """, (apt_dict["doctor_id"], apt_dict["appointment_date"], apt_dict["time_slot"]))
        
        conn.commit()
        conn.close()
        
        return {
            "success": True,
            "appointment": apt_dict,
            "message": f"Appointment {apt_dict['id']} with {apt_dict['doctor_name']} on {apt_dict['appointment_date']} at {apt_dict['time_slot']} has been successfully cancelled."
        }

def list_appointments(phone: Optional[str] = None) -> List[Dict[str, Any]]:
    with _lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        if phone:
            norm = normalize_phone(phone)
            cursor.execute("""
                SELECT * FROM appointments
                WHERE normalized_phone LIKE ? OR patient_phone LIKE ?
                ORDER BY created_at DESC
            """, (f"%{norm[-10:]}%", f"%{phone}%"))
        else:
            cursor.execute("SELECT * FROM appointments ORDER BY created_at DESC")
            
        appointments = [dict(row) for row in cursor.fetchall()]
        conn.close()
        return appointments

# Initialize DB on module load
init_db()
