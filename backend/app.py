import os
import sys
import secrets
import hashlib

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv
from models import get_db, init_db, seed_demo_data
from datetime import datetime, timedelta
from functools import wraps
import re

# Load environment variables
load_dotenv()

app = Flask(__name__)
app.config['SECRET_KEY'] = os.getenv('SECRET_KEY', 'dev-key-placeholder')

# Configure CORS
allowed_origins = os.getenv('ALLOWED_ORIGINS', '*').split(',')
CORS(app, resources={r"/*": {"origins": allowed_origins}})

# Initialize Database
init_db()
seed_demo_data()

DUPLICATE_SCAN_WINDOW_SECONDS = 10

# ─────────────────────────────────────────────────
# ADMIN AUTHENTICATION
# ─────────────────────────────────────────────────
# Admin credentials are set via environment variables:
#   ADMIN_USERNAME  (default: admin)
#   ADMIN_PASSWORD  (default: changeme — override in .env!)
#
# The /admin/login endpoint issues a session token stored
# server-side in memory. Tokens expire after 8 hours.

_sessions: dict[str, datetime] = {}  # token -> expiry
SESSION_TTL_HOURS = 8

ADMIN_USERNAME = os.getenv('ADMIN_USERNAME', 'admin')
ADMIN_PASSWORD = os.getenv('ADMIN_PASSWORD', 'changeme')


def _hash(val: str) -> str:
    return hashlib.sha256(val.encode()).hexdigest()


def require_admin(f):
    """Decorator that enforces admin token authentication."""
    @wraps(f)
    def wrapper(*args, **kwargs):
        token = request.headers.get('X-Admin-Token') or request.args.get('token')
        if not token:
            return jsonify({'error': 'Unauthorized — token required'}), 401
        expiry = _sessions.get(token)
        if not expiry or datetime.utcnow() > expiry:
            _sessions.pop(token, None)
            return jsonify({'error': 'Unauthorized — invalid or expired token'}), 401
        # Slide the expiry window on active use
        _sessions[token] = datetime.utcnow() + timedelta(hours=SESSION_TTL_HOURS)
        return f(*args, **kwargs)
    return wrapper


@app.route('/admin/login', methods=['POST'])
def admin_login():
    data = request.json or {}
    username = (data.get('username') or '').strip()
    password = data.get('password') or ''

    if username != ADMIN_USERNAME or password != ADMIN_PASSWORD:
        return jsonify({'error': 'Invalid credentials'}), 401

    token = secrets.token_hex(32)
    _sessions[token] = datetime.utcnow() + timedelta(hours=SESSION_TTL_HOURS)
    return jsonify({'token': token, 'expires_in_hours': SESSION_TTL_HOURS})


@app.route('/admin/logout', methods=['POST'])
def admin_logout():
    token = request.headers.get('X-Admin-Token')
    _sessions.pop(token, None)
    return jsonify({'success': True})


# ─────────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────────

def is_valid_student_number(sn):
    return bool(re.match(r'^[A-Za-z0-9\-]{3,20}$', sn or ''))


# ─────────────────────────────────────────────────
# PUBLIC — GATE VERIFY (no auth — used by scanner)
# ─────────────────────────────────────────────────

@app.route("/verify", methods=["POST"])
def verify():
    data = request.json or {}
    student_number = (data.get("student_number") or "").strip().upper()
    gate = data.get("gate", "MAIN")

    if not student_number:
        return jsonify({"status": "DENIED", "message": "No student number provided"}), 400

    if not is_valid_student_number(student_number):
        return jsonify({"status": "DENIED", "message": "Invalid QR code format"}), 400

    conn = get_db()
    cursor = conn.cursor()

    window = (datetime.utcnow() - timedelta(seconds=DUPLICATE_SCAN_WINDOW_SECONDS)).isoformat()
    recent = cursor.execute(
        "SELECT id FROM logs WHERE student_number=? AND timestamp > ?",
        (student_number, window)
    ).fetchone()
    if recent:
        conn.close()
        return jsonify({"status": "DENIED", "message": "Duplicate scan — please wait before scanning again"}), 429

    student = cursor.execute(
        "SELECT * FROM students WHERE student_number=?",
        (student_number,)
    ).fetchone()

    if not student:
        cursor.execute(
            "INSERT INTO logs (student_number, result, gate, message) VALUES (?,?,?,?)",
            (student_number, "DENIED", gate, "Student not found")
        )
        conn.commit()
        conn.close()
        return jsonify({"status": "DENIED", "message": "Student not found in system"})

    if student["status"] != "active":
        msg = f"Account is {student['status']}"
        cursor.execute(
            "INSERT INTO logs (student_number, result, gate, message) VALUES (?,?,?,?)",
            (student_number, "DENIED", gate, msg)
        )
        conn.commit()
        conn.close()
        return jsonify({
            "status": "DENIED",
            "name": student["full_name"],
            "course": student["course"],
            "student_status": student["status"],
            "message": msg
        })

    cursor.execute(
        "INSERT INTO logs (student_number, result, gate, message) VALUES (?,?,?,?)",
        (student_number, "GRANTED", gate, "Access granted")
    )
    conn.commit()
    conn.close()

    return jsonify({
        "status": "GRANTED",
        "name": student["full_name"],
        "course": student["course"],
        "student_number": student["student_number"],
        "year_level": student["year_level"],
        "photo_url": student["photo_url"],
        "message": "Welcome! Access granted."
    })


# ─────────────────────────────────────────────────
# ADMIN — STUDENTS  (protected)
# ─────────────────────────────────────────────────

@app.route("/admin/students", methods=["GET"])
@require_admin
def list_students():
    conn = get_db()
    rows = conn.execute("SELECT * FROM students ORDER BY full_name").fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route("/admin/students", methods=["POST"])
@require_admin
def add_student():
    d = request.json or {}
    required = ["student_number", "full_name", "course"]
    if not all(d.get(k) for k in required):
        return jsonify({"error": "Missing required fields"}), 400

    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO students (student_number, full_name, course, year_level, status, photo_url) VALUES (?,?,?,?,?,?)",
            (
                d["student_number"].strip().upper(),
                d["full_name"].strip(),
                d["course"].strip(),
                d.get("year_level", "1st Year"),
                d.get("status", "active"),
                d.get("photo_url", "")
            )
        )
        conn.commit()
        conn.close()
        return jsonify({"success": True}), 201
    except Exception as e:
        conn.close()
        return jsonify({"error": str(e)}), 400


@app.route("/admin/students/<student_number>", methods=["PUT"])
@require_admin
def update_student(student_number):
    d = request.json or {}
    conn = get_db()
    conn.execute(
        "UPDATE students SET full_name=?, course=?, year_level=?, status=?, photo_url=? WHERE student_number=?",
        (d.get("full_name",""), d.get("course",""), d.get("year_level","1st Year"),
         d.get("status","active"), d.get("photo_url",""), student_number.upper())
    )
    conn.commit()
    conn.close()
    return jsonify({"success": True})


@app.route("/admin/students/<student_number>", methods=["DELETE"])
@require_admin
def delete_student(student_number):
    conn = get_db()
    conn.execute("DELETE FROM students WHERE student_number=?", (student_number.upper(),))
    conn.commit()
    conn.close()
    return jsonify({"success": True})


# ─────────────────────────────────────────────────
# ADMIN — LOGS & STATS  (protected)
# ─────────────────────────────────────────────────

@app.route("/admin/logs", methods=["GET"])
@require_admin
def get_logs():
    date_filter = request.args.get("date")
    gate_filter = request.args.get("gate")
    limit = min(int(request.args.get("limit", 200)), 1000)

    query = "SELECT * FROM logs WHERE 1=1"
    params = []
    if date_filter:
        query += " AND DATE(timestamp) = ?"
        params.append(date_filter)
    if gate_filter:
        query += " AND gate = ?"
        params.append(gate_filter)
    query += " ORDER BY timestamp DESC LIMIT ?"
    params.append(limit)

    conn = get_db()
    rows = conn.execute(query, params).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route("/admin/stats", methods=["GET"])
@require_admin
def get_stats():
    conn = get_db()
    total_students  = conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]
    active_students = conn.execute("SELECT COUNT(*) FROM students WHERE status='active'").fetchone()[0]
    suspended       = conn.execute("SELECT COUNT(*) FROM students WHERE status='suspended'").fetchone()[0]
    expired         = conn.execute("SELECT COUNT(*) FROM students WHERE status='expired'").fetchone()[0]
    today_scans     = conn.execute("SELECT COUNT(*) FROM logs WHERE DATE(timestamp)=DATE('now')").fetchone()[0]
    today_granted   = conn.execute("SELECT COUNT(*) FROM logs WHERE DATE(timestamp)=DATE('now') AND result='GRANTED'").fetchone()[0]
    total_logs      = conn.execute("SELECT COUNT(*) FROM logs").fetchone()[0]
    conn.close()
    return jsonify({
        "total_students": total_students, "active_students": active_students,
        "suspended": suspended, "expired": expired,
        "today_scans": today_scans, "today_granted": today_granted, "total_logs": total_logs
    })


# ─────────────────────────────────────────────────
# HEALTH CHECK  (public — used by Docker/load balancer)
# ─────────────────────────────────────────────────

@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"}), 200


if __name__ == "__main__":
    port = int(os.getenv('PORT', 5000))
    debug = os.getenv('DEBUG', 'False').lower() == 'true'
    app.run(debug=debug, host="0.0.0.0", port=port)
