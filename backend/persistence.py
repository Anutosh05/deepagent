import sqlite3
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"

def connect():
    DATA.mkdir(exist_ok=True)
    conn = sqlite3.connect(DATA / "business.sqlite", timeout=10)
    conn.row_factory = sqlite3.Row
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, customer TEXT, status TEXT);
    CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT, request_id TEXT UNIQUE);
    INSERT OR IGNORE INTO orders VALUES ('ORD-100','Asha','processing');
    INSERT OR IGNORE INTO orders VALUES ('ORD-101','Ravi','shipped');
    """)
    return conn
