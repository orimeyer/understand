from firebase_admin import auth
from firebase_config import db

def verify_google_token(id_token: str):
    try:
        decoded_token = auth.verify_id_token(id_token)
        uid = decoded_token["uid"]
        email = decoded_token.get("email", "")
        name = decoded_token.get("name", "")
        
        user_ref = db.collection("users").document(uid)
        if not user_ref.get().exists:
            user_ref.set({
                "uid": uid,
                "email": email,
                "name": name,
                "currency": 1000,
                "wins": 0,
                "losses": 0
            })
        
        return uid
    except Exception as e:
        print(f"Token invalid: {e}")
        return None