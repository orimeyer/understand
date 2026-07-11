import sqlite3
import json

DB_PATH = r"C:\Users\Etamar\.local\share\mimocode\mimocode.db"
conn = sqlite3.connect(DB_PATH)
conn.row_factory = sqlite3.Row
cur = conn.cursor()

# Focus on sessions from last 7 days for this project
sessions = [
    "ses_0b1dbcb62ffedWSn8pjciMF95M",  # Run backend alongside frontend without Docker
    "ses_0b3d1d988ffeJYOag04tMZmmpw",  # Backend and frontend run commands for testing
    "ses_0b3e5ed68ffeIjJrYp67WVZHJZ",  # Backend and frontend run commands
]

for sid in sessions:
    print(f"\n{'='*80}")
    cur.execute("SELECT title, time_created FROM session WHERE id=?", (sid,))
    s = cur.fetchone()
    print(f"SESSION: {sid}")
    print(f"  Title: {s['title']}")
    
    # Get user messages
    cur.execute("""
        SELECT m.id, json_extract(m.data, '$.role') as role, m.time_created, m.agent_id
        FROM message m
        WHERE m.session_id=? 
        ORDER BY m.time_created, m.id
    """, (sid,))
    messages = cur.fetchall()
    
    for msg in messages:
        role = msg['role']
        agent_id = msg['agent_id'] or 'main'
        
        # Get parts for this message
        cur.execute("""
            SELECT json_extract(p.data, '$.type') as part_type,
                   json_extract(p.data, '$.tool') as tool,
                   json_extract(p.data, '$.text') as text,
                   substr(p.data, 1, 500) as preview
            FROM part p
            WHERE p.message_id=?
            ORDER BY p.time_created, p.id
        """, (msg['id'],))
        parts = cur.fetchall()
        
        if role == 'user':
            # Show user messages
            for part in parts:
                if part['part_type'] == 'text' and part['text']:
                    print(f"\n  [USER] {part['text'][:300]}")
        
        if role == 'assistant' and agent_id == 'main':
            # Show assistant tool calls
            for part in parts:
                if part['part_type'] == 'tool':
                    tool = part['tool']
                    print(f"\n  [TOOL] {tool}")
                    if part['text']:
                        print(f"         text: {part['text'][:200]}")
                    if part['preview']:
                        # Try to extract meaningful data from tool preview
                        try:
                            d = json.loads(part['preview'] + '}}')  # might not be complete
                        except:
                            pass
                elif part['part_type'] == 'text' and part['text']:
                    print(f"\n  [ASST] {part['text'][:300]}")

conn.close()
