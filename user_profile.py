from firebase_config import db

def get_user_data(uid: str):
    try:
        user_ref = db.collection("users").document(uid)
        user_doc = user_ref.get()
        
        if user_doc.exists:
            return user_doc.to_dict()
        else:
            return None
    except Exception as e:
        print(f"Error fetching user data: {e}")
        return None