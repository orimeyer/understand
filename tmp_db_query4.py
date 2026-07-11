import sqlite3
import json

DB_PATH = r"C:\Users\Etamar\.local\share\mimocode\mimocode.db"
conn = sqlite3.connect(DB_PATH)
conn.row_factory = sqlite3.Row
cur = conn.cursor()

# Search for user messages with rule-like keywords across ALL sessions for this project
# Focus on the last 7 days: timestamps > 1783100000000 (Jul 4 2026 roughly)
cutoff = 1783100000000  # approx Jul 4 2026

cur.execute("""
    SELECT s.id as session_id, s.title, s.time_created,
           json_extract(p.data, '$.text') as text
    FROM session s
    JOIN message m ON m.session_id = s.id
    JOIN part p ON p.message_id = m.id
    WHERE s.directory = 'C:\\Yaniv\\YanivBackend'
      AND json_extract(m.data, '$.role') = 'user'
      AND json_extract(p.data, '$.type') = 'text'
      AND s.time_created > ?
    ORDER BY s.time_created DESC
""", (cutoff,))

for row in cur.fetchall():
    text = row['text']
    if text and len(text) > 5:
        print(f"[{row['session_id'][:20]}] {row['title'][:50]}")
        print(f"  USER: {text[:400]}")
        print()

# Also search for user messages with rules across ALL sessions (older)
cur.execute("""
    SELECT s.id as session_id, s.title, s.time_created,
           json_extract(p.data, '$.text') as text
    FROM session s
    JOIN message m ON m.session_id = s.id
    JOIN part p ON p.message_id = m.id
    WHERE s.directory = 'C:\\Yaniv\\YanivBackend'
      AND json_extract(m.data, '$.role') = 'user'
      AND json_extract(p.data, '$.type') = 'text'
      AND s.time_created <= ?
    ORDER BY s.time_created DESC
""", (cutoff,))

print("\n=== OLDER SESSIONS USER MESSAGES ===\n")
for row in cur.fetchall():
    text = row['text']
    if text and len(text) > 5:
        lower = text.lower()
        keywords = ['always', 'never', 'remember', 'rule', 'decision', 'decided', 'prefer', 'use ', "don't", 'should', 'must', 'need']
        if any(k in lower for k in keywords):
            print(f"[{row['session_id'][:20]}] {row['title'][:50]}")
            print(f"  USER: {text[:400]}")
            print()

conn.close()
