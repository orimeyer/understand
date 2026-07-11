import sqlite3
import json
import sys

DB_PATH = r"C:\Users\Etamar\.local\share\mimocode\mimocode.db"
conn = sqlite3.connect(DB_PATH)
cur = conn.cursor()

print("=== TABLES ===")
cur.execute("SELECT name FROM sqlite_master WHERE type='table'")
for r in cur.fetchall():
    print(r[0])

print("\n=== RECENT SESSIONS ===")
cur.execute("SELECT id, directory, title, time_created FROM session ORDER BY time_created DESC LIMIT 20")
for r in cur.fetchall():
    print(f"  {r[0]} | dir={r[1]} | title={r[2]} | created={r[3]}")

# Get session IDs
cur.execute("SELECT id, directory, title, time_created FROM session ORDER BY time_created DESC LIMIT 20")
session_ids = [r[0] for r in cur.fetchall()]

print("\n=== RECENT SESSIONS WITH MESSAGE COUNT ===")
for sid in session_ids:
    cur.execute("SELECT COUNT(*) FROM message WHERE session_id=?", (sid,))
    msg_count = cur.fetchone()[0]
    print(f"  {sid}: {msg_count} messages")

conn.close()
