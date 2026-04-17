import sqlite3
import os

# Allow DB path to be overridden via environment variable for deployment flexibility
_default_db = os.path.join(os.path.dirname(os.path.abspath(__file__)), "database.db")
DB_PATH = os.getenv("DB_PATH", _default_db)

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    c = conn.cursor()
    c.execute("""
        CREATE TABLE IF NOT EXISTS students (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_number TEXT UNIQUE NOT NULL,
            full_name TEXT NOT NULL,
            course TEXT NOT NULL,
            year_level TEXT DEFAULT '1st Year',
            status TEXT DEFAULT 'active' CHECK(status IN ('active','suspended','expired')),
            photo_url TEXT DEFAULT ''
        )
    """)
    c.execute("""
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_number TEXT NOT NULL,
            result TEXT NOT NULL,
            gate TEXT DEFAULT 'MAIN',
            message TEXT DEFAULT '',
            timestamp DATETIME DEFAULT (datetime('now'))
        )
    """)
    conn.commit()
    conn.close()

def seed_demo_data():
    conn = get_db()
    existing = conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]
    if existing == 0:
        students = [
            ("STU001", "Alice Dlamini",     "BS Computer Science",       "3rd Year", "active"),
            ("STU002", "Bongani Nkosi",     "BS Information Technology",  "2nd Year", "active"),
            ("STU003", "Cindy Motsa",       "BS Electronics Engineering", "4th Year", "active"),
            ("STU004", "David Shongwe",     "BS Civil Engineering",       "1st Year", "active"),
            ("STU005", "Esther Mhlanga",    "BS Nursing",                 "2nd Year", "active"),
            ("STU006", "Felix Zwane",       "BS Business Admin",          "3rd Year", "suspended"),
            ("STU007", "Grace Simelane",    "BS Education",               "4th Year", "expired"),
            ("STU008", "Henry Dube",        "BS Architecture",            "1st Year", "active"),
        ]
        conn.executemany(
            "INSERT INTO students (student_number, full_name, course, year_level, status) VALUES (?,?,?,?,?)",
            students
        )
        conn.commit()
    conn.close()
