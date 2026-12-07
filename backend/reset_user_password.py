
from getpass import getpass

from app.database import SessionLocal
from app.models.user import User
from app.services.auth_service import hash_password


db = SessionLocal()

try:
    email = input("Enter User A registered email: ").strip()
    new_password = getpass("Enter new password: ")
    confirm_password = getpass("Confirm new password: ")

    if len(new_password) < 8 or len(new_password) > 72:
        raise ValueError("Password must be 8 to 72 characters.")

    if new_password != confirm_password:
        raise ValueError("Passwords do not match.")

    user = db.query(User).filter(
        User.email == email
    ).first()

    if user is None:
        raise ValueError("User account not found.")

    user.password_hash = hash_password(new_password)

    db.commit()

    print("\nSUCCESS: User A password has been reset.")

except Exception as error:
    db.rollback()
    print(f"\nERROR: {error}")

finally:
    db.close()
