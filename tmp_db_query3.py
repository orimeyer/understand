import sqlite3
import json

DB_PATH = r"C:\Users\Etamar\.local\share\mimocode\mimocode.db"
conn = sqlite3.connect(DB_PATH)
conn.row_factory = sqlite3.Row
cur = conn.cursor()

# Check the run-commands sessions for any durable info beyond what's in MEMORY
# ses_0b1dbcb62ffedWSn8pjciMF95M - Run backend alongside frontend without Docker
# ses_0b3d1d988ffeJYOag04tMZmmpw - Backend and frontend run commands for testing
# ses_0b3e5ed68ffeIjJrYp67WVZHJZ - Backend and frontend run commands

sessions = [
    ("ses_0b1dbcb62ffedWSn8pjciMF95M", "Run backend alongside frontend without Docker"),
    ("ses_0b3d1d988ffeJYOag04tMZmmpw", "Backend and frontend run commands for testing"),
    ("ses_0b3e5ed68ffeIjJrYp67WVZHJZ", "Backend and frontend run commands"),
]

for sid, title in sessions:
    print(f"\n{'='*80}")
    print(f"SESSION: {sid}")
    print(f"Title: {title}")
    
    # Get all assistant text outputs
    cur.execute("""
        SELECT m.id, m.agent_id, m.time_created
        FROM message m
        WHERE m.session_id=? AND json_extract(m.data, '$.role') = 'assistant'
        ORDER BY m.time_created, m.id
    """, (sid,))
    assistant_msgs = cur.fetchall()
    
    for msg in assistant_msgs:
        cur.execute("""
            SELECT json_extract(p.data, '$.type') as part_type,
                   json_extract(p.data, '$.tool') as tool,
                   json_extract(p.data, '$.text') as text,
                   substr(p.data, 1, 600) as preview
            FROM part p
            WHERE p.message_id=? AND p.session_id=?
            ORDER BY p.time_created, p.id
        """, (msg['id'], sid))
        parts = cur.fetchall()
        
        for part in parts:
            if part['part_type'] == 'text' and part['text']:
                print(f"\n  [ASST TEXT] {part['text'][:500]}")
            elif part['part_type'] == 'tool' and part['tool']:
                # Show tool calls with interesting output
                tool = part['tool']
                if tool in ('bash', 'read', 'memory'):
                    print(f"\n  [TOOL: {tool}] preview: {part['preview'][:300]}")

    # Also check for user messages that contain rules/decisions
    cur.execute("""
        SELECT json_extract(p.data, '$.text') as text
        FROM message m
        JOIN part p ON p.message_id = m.id
        WHERE m.session_id=? AND json_extract(m.data, '$.role') = 'user'
          AND json_extract(p.data, '$.type') = 'text'
        ORDER BY m.time_created
    """, (sid,))
    user_msgs = cur.fetchall()
    
    for um in user_msgs:
        if um['text']:
            # Check for keywords indicating rules/decisions
            lower = um['text'].lower()
            keywords = ['always', 'never', 'remember', 'rule', 'decision', 'decided', 'prefer', 'use ', 'don\'t']
            if any(k in lower for k in keywords):
                print(f"\n  [USER KEYWORD] {um['text'][:300]}")

conn.close()
