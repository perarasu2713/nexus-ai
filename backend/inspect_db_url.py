
from pathlib import Path
from dotenv import load_dotenv
from sqlalchemy.engine import make_url
import os

load_dotenv(Path(__file__).resolve().parent / ".env")

url = os.getenv("DATABASE_URL")

if not url:
    print("ERROR: DATABASE_URL not found")
else:
    try:
        parsed = make_url(url)

        print("\n--- NEXUS AI CONNECTION DIAGNOSTICS ---")
        print("Username:", parsed.username)
        print("Hostname:", parsed.host)
        print("Port:", parsed.port)
        print("Database:", parsed.database)
        print("Password present:", bool(parsed.password))
        print("Password length:", len(parsed.password or ""))
        print("Password contains brackets:",
              "[" in (parsed.password or "") or
              "]" in (parsed.password or ""))
        print("Password contains @:",
              "@" in (parsed.password or ""))
        print("---------------------------------------")

    except Exception as error:
        print("URL parsing failed:", type(error).__name__)
