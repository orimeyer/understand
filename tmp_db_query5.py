import sqlite3
import json

DB_PATH = r"C:\Users\Etamar\.local\share\mimocode\mimocode.db"
conn = sqlite3.connect(DB_PATH)
conn.row_factory = sqlite3.Row
cur = conn.cursor()

# Check session ses_0d69dceaaffeVdPL2L7sv3Laxc for lobby-related tool calls
sid = "ses_0d69dceaaffeVdPL2L7sv3Laxc"

cur.execute("""
    SELECT m.id, m.agent_id, m.time_created,
           json_extract(m.data, '$.role') as role
    FROM message m
    WHERE m.session_id=? 
    ORDER BY m.time_created, m.id
""", (sid,))
messages = cur.fetchall()

print(f"SESSION: {sid}")
print(f"Total messages: {len(messages)}")

# Look for write/edit tool calls related to lobby
for msg in messages:
    if msg['role'] != 'assistant':
        continue
    cur.execute("""
        SELECT json_extract(p.data, '$.type') as part_type,
               json_extract(p.data, '$.tool') as tool,
               json_extract(p.data, '$.text') as text,
               substr(p.data, 1, 800) as preview
        FROM part p
        WHERE p.message_id=?
        ORDER BY p.time_created, p.id
    """, (msg['id'],))
    parts = cur.fetchall()
    
    for part in parts:
        if part['part_type'] == 'tool' and part['tool'] in ('write', 'edit', 'bash'):
            preview = part['preview'] or ''
            if 'lobby' in preview.lower() or 'game' in preview.lower() or 'update-name' in preview.lower():
                print(f"\n  [TOOL: {part['tool']}] {preview[:500]}")

# Also search for "lobby" in assistant text
print("\n=== ASSISTANT TEXT mentioning lobby ===")
for msg in messages:
    if msg['role'] != 'assistant':
        continue
    cur.execute("""
        SELECT json_extract(p.data, '$.text') as text
        FROM part p
        WHERE p.message_id=? AND json_extract(p.data, '$.type') = 'text'
    """, (msg['id'],))
    parts = cur.fetchall()
    for part in parts:
        if part['text'] and 'lobby' in part['text'].lower():
            print(f"\n  {part['text'][:500]}")

conn.close()
