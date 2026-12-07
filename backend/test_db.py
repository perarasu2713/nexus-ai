
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text

# Load backend environment variables
load_dotenv(Path(__file__).resolve().parent / ".env")

# Read Supabase connection URL
DATABASE_URL = os.getenv("DATABASE_URL")

if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is missing from backend/.env")

# Use the installed Psycopg 3 driver
if DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace(
        "postgresql://",
        "postgresql+psycopg://",
        1
    )
elif DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace(
        "postgres://",
        "postgresql+psycopg://",
        1
    )

# Create database engine
engine = create_engine(
    DATABASE_URL,
    connect_args={"sslmode": "require"},
    pool_pre_ping=True
)

# Test actual database connection
try:
    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT
                    current_database() AS database_name,
                    current_user AS database_user,
                    NOW() AS connected_at
            """)
        )

        details = result.fetchone()

        print("\n================================")
        print(" NEXUS AI DATABASE CONNECTION ")
        print("================================")
        print("Status: CONNECTED")
        print("Database:", details.database_name)
        print("User:", details.database_user)
        print("Connected at:", details.connected_at)
        print("================================\n")

except Exception as error:
    print("\nDATABASE CONNECTION FAILED")
    print("Error:", error)

finally:
    engine.dispose()
